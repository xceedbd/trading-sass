import {
  BrokerAuthError,
  BrokerServerNotFoundError,
  type IBrokerGateway,
} from '@app/broker-gateway';
import {
  BaseService,
  ExternalServiceError,
  inject,
  injectable,
  NotFoundError,
  PaymentRequiredError,
  TOKENS,
  type IClock,
  type Logger,
} from '@app/core';
import type { BrokerAccount } from '@app/database';
import type { BrokerAccountDto, ConnectBrokerAccountDto } from '@app/shared';
import { API_TOKENS } from '../../bootstrap/tokens.js';
import { BrokerAccountMapper } from './broker-account.mapper.js';
import {
  BrokerAccountExistsError,
  BrokerAccountLimitError,
  BrokerUnavailableError,
} from './broker-accounts.errors.js';
import { BrokerAccountsRepository } from './broker-accounts.repository.js';
import { AuditService } from '../audit/audit.service.js';

export interface BrokerBox {
  gateway: IBrokerGateway | null;
  wait: (ms: number) => Promise<void>;
}

/** Provisioning attempts within one request while the provider detects broker settings. */
const PROVISION_ATTEMPTS = 3;
const MAX_WAIT_SECONDS = 10;

export interface ConnectResult {
  account: BrokerAccountDto;
  /** True while the provider is still detecting the broker: submit the same details again. */
  pending: boolean;
}

/**
 * Customers' MT4/MT5 connections (F-034, FR-11..14). The password goes
 * straight to the broker gateway inside this request and is never stored,
 * logged or returned (CLAUDE.md §4.9). Provisioning is keyed by the row id
 * (and its connect time), so a repeated submit resumes the same account.
 */
@injectable()
export class BrokerAccountsService extends BaseService {
  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) private readonly clock: IClock,
    @inject(API_TOKENS.Broker) private readonly broker: BrokerBox,
    private readonly repo: BrokerAccountsRepository,
    private readonly audit: AuditService,
  ) {
    super(logger);
  }

  async list(userId: string): Promise<BrokerAccountDto[]> {
    return (await this.repo.listFor(userId)).map((a) => BrokerAccountMapper.dto(a));
  }

  async connect(userId: string, dto: ConnectBrokerAccountDto): Promise<ConnectResult> {
    const gateway = this.gateway();
    const existing = await this.repo.findByKey(userId, dto.server, dto.login);
    const live = existing !== null && existing.deletedAt === null;
    if (live && existing.providerAccountId !== null) throw new BrokerAccountExistsError();

    const max = await this.repo.accountLimit(userId);
    if (max === null)
      throw new PaymentRequiredError('An active plan is needed to connect a broker');
    if ((await this.repo.countActive(userId, existing?.id)) >= max) {
      throw new BrokerAccountLimitError(max);
    }

    const row = live ? existing : await this.open(userId, dto, existing);
    try {
      const result = await this.provision(gateway, row, dto);
      await this.audit.record({
        actorId: userId,
        action: 'BROKER_CONNECT',
        entity: 'BrokerAccount',
        entityId: row.id,
        meta: { server: dto.server, login: dto.login, platform: dto.platform },
      });
      return result;
    } catch (error) {
      if (error instanceof BrokerAuthError || error instanceof BrokerServerNotFoundError) {
        // Nothing was created at the provider: drop the attempt so it doesn't count.
        await this.repo.update(row.id, {
          status: 'REMOVED',
          deletedAt: this.clock.now(),
          lastError: error.message,
        });
      } else {
        await this.repo.update(row.id, {
          status: 'ERROR',
          lastError: 'The broker connection could not be set up. Please try again.',
        });
      }
      this.logger.warn(
        { userId, brokerAccountId: row.id, code: (error as { code?: string }).code },
        'broker connect failed',
      );
      throw error;
    }
  }

  /** Reads deployment state and, once connected, balance/equity/access from the terminal. */
  async refresh(userId: string, id: string): Promise<BrokerAccountDto> {
    const account = await this.owned(userId, id);
    if (account.providerAccountId === null) return BrokerAccountMapper.dto(account);
    const gateway = this.gateway();
    const provider = await gateway.getAccountStatus(account.providerAccountId);
    const status = BrokerAccountMapper.status(provider);
    const info =
      status === 'CONNECTED' ? await gateway.getAccountInfo(account.providerAccountId) : null;
    const updated = await this.repo.update(account.id, {
      status,
      lastSyncedAt: this.clock.now(),
      lastError: status === 'ERROR' ? 'The broker terminal could not be started.' : null,
      ...(info === null ? {} : BrokerAccountMapper.fromInfo(info)),
    });
    return BrokerAccountMapper.dto(updated);
  }

  /** Removes the provider account (it stops trading) and hides ours; trade history stays. */
  async remove(userId: string, id: string): Promise<void> {
    const account = await this.owned(userId, id);
    if (account.providerAccountId !== null) {
      try {
        await this.gateway().removeAccount(account.providerAccountId);
      } catch (error) {
        const gone = error instanceof ExternalServiceError && error.upstreamStatus === 404;
        if (!gone) throw error;
      }
    }
    await this.repo.update(account.id, {
      status: 'REMOVED',
      deletedAt: this.clock.now(),
      autoTradeEnabled: false,
      providerAccountId: null,
    });
    this.logger.info({ userId, brokerAccountId: account.id }, 'broker account removed');
    await this.audit.record({
      actorId: userId,
      action: 'BROKER_REMOVE',
      entity: 'BrokerAccount',
      entityId: account.id,
      meta: { server: account.server, login: account.login },
    });
  }

  private async provision(
    gateway: IBrokerGateway,
    row: BrokerAccount,
    dto: ConnectBrokerAccountDto,
  ): Promise<ConnectResult> {
    for (let attempt = 1; attempt <= PROVISION_ATTEMPTS; attempt++) {
      const result = await gateway.provisionAccount({
        requestId: `${row.id}.${String(row.createdAt.getTime())}`,
        name: dto.label ?? `${dto.login}@${dto.server}`,
        server: dto.server,
        login: dto.login,
        password: dto.password,
        platform: dto.platform === 'MT4' ? 'mt4' : 'mt5',
      });
      if (result.status === 'created') {
        await gateway.deployAccount(result.providerAccountId);
        const saved = await this.repo.update(row.id, {
          providerAccountId: result.providerAccountId,
          status: 'DEPLOYING',
          lastError: null,
        });
        this.logger.info({ brokerAccountId: row.id }, 'broker account provisioned');
        return { account: BrokerAccountMapper.dto(saved), pending: false };
      }
      if (attempt < PROVISION_ATTEMPTS) {
        await this.broker.wait(Math.min(result.retryAfterSeconds, MAX_WAIT_SECONDS) * 1000);
      }
    }
    const saved = await this.repo.update(row.id, {
      status: 'PENDING',
      lastError:
        'The broker settings are still being detected. Submit the same details again in a minute.',
    });
    return { account: BrokerAccountMapper.dto(saved), pending: true };
  }

  /** A new row, or a removed one for the same login brought back (unique user+server+login). */
  private open(
    userId: string,
    dto: ConnectBrokerAccountDto,
    removed: BrokerAccount | null,
  ): Promise<BrokerAccount> {
    const fields = {
      label: dto.label ?? null,
      platform: dto.platform,
      accessType: 'TRADING' as const,
      status: 'PENDING' as const,
      lastError: null,
    };
    if (removed === null) {
      return this.repo.create({ userId, server: dto.server, login: dto.login, ...fields });
    }
    // A new createdAt gives the provider a new request id (the old account was deleted there).
    return this.repo.update(removed.id, {
      ...fields,
      deletedAt: null,
      providerAccountId: null,
      createdAt: this.clock.now(),
      balance: null,
      equity: null,
      lastSyncedAt: null,
    });
  }

  private async owned(userId: string, id: string): Promise<BrokerAccount> {
    const account = await this.repo.findOwned(userId, id);
    if (!account) throw new NotFoundError('Broker account');
    return account;
  }

  private gateway(): IBrokerGateway {
    if (this.broker.gateway === null) throw new BrokerUnavailableError();
    return this.broker.gateway;
  }
}
