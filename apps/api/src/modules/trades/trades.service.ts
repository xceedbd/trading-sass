import {
  BaseService,
  inject,
  injectable,
  NotFoundError,
  TOKENS,
  ValidationError,
  type IClock,
  type Logger,
} from '@app/core';
import { Prisma, type PrismaClient } from '@app/database';
import type { ManualTradeDto, Paginated, TradeDto, TradeListQuery } from '@app/shared';
import { OrderPlacer, TradePlanner, TradeStore } from '@app/trading';
import { API_TOKENS } from '../../bootstrap/tokens.js';
import type { AuthContext } from '../auth/index.js';
import { SignalsService } from '../signals/index.js';
import { TradeMapper } from './trade.mapper.js';
import { TradeAccounts } from './trade-accounts.js';
import { IdempotencyKeyConflictError } from './trades.errors.js';
import { TradesRepository } from './trades.repository.js';
import { AuditService } from '../audit/audit.service.js';

export interface PlaceResult {
  trade: TradeDto;
  /** False when the idempotency key was seen before and the stored trade is returned. */
  created: boolean;
}

/**
 * Manual trades (FR-23), sent through the shared `OrderPlacer`: the row is
 * stored under the client's idempotency key before the order goes out, so a
 * double click or retry returns the same trade and never sends twice.
 */
@injectable()
export class TradesService extends BaseService {
  private readonly placer: OrderPlacer;

  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) clock: IClock,
    @inject(API_TOKENS.Prisma) prisma: PrismaClient,
    private readonly repo: TradesRepository,
    private readonly signals: SignalsService,
    private readonly accounts: TradeAccounts,
    private readonly audit: AuditService,
  ) {
    super(logger);
    this.placer = new OrderPlacer(this.logger, clock, new TradeStore(prisma));
  }

  async place(caller: AuthContext, dto: ManualTradeDto): Promise<PlaceResult> {
    const replay = await this.replay(caller.userId, dto.idempotencyKey);
    if (replay !== null) return replay;

    await this.assertEntitled(caller, dto);
    const { account, providerAccountId, gateway } = await this.accounts.tradable(
      caller.userId,
      dto.brokerAccountId,
    );
    const { brokerSymbol } = await this.accounts.symbol(dto.symbolId, account.server);
    const spec = await gateway.getSymbolSpec(providerAccountId, brokerSymbol);
    if (!TradePlanner.lotAllowed(dto.lot, spec)) {
      const step = new Prisma.Decimal(spec.volumeStep).toFixed();
      throw new ValidationError(
        `Lot must be between ${spec.minVolume} and ${spec.maxVolume} in steps of ${step}`,
        [{ path: 'lot', message: 'Not allowed by the broker' }],
      );
    }

    const outcome = await this.placer.place({
      gateway,
      providerAccountId,
      trade: {
        userId: caller.userId,
        brokerAccountId: account.id,
        signalId: dto.signalId ?? null,
        symbolId: dto.symbolId,
        source: 'MANUAL',
        direction: dto.direction,
        orderType: dto.orderType,
        brokerSymbol,
        lot: dto.lot,
        remainingLot: dto.lot,
        requestedEntry: dto.entry,
        stopLoss: dto.stopLoss,
        takeProfit: dto.takeProfit,
        idempotencyKey: dto.idempotencyKey,
      },
      order: {
        symbol: brokerSymbol,
        direction: dto.direction,
        orderType: dto.orderType,
        volume: dto.lot,
        ...(dto.orderType === 'MARKET' ? {} : { openPrice: dto.entry }),
        stopLoss: dto.stopLoss,
        takeProfit: dto.takeProfit,
      },
    });
    if (outcome.trade.userId !== caller.userId) throw new IdempotencyKeyConflictError();
    if (outcome.status === 'placed') {
      await this.audit.record({
        actorId: caller.userId,
        action: 'TRADE_PLACE',
        entity: 'Trade',
        entityId: outcome.trade.id,
        meta: {
          brokerAccountId: account.id,
          symbol: brokerSymbol,
          direction: dto.direction,
          orderType: dto.orderType,
          lot: dto.lot,
          status: outcome.trade.status,
        },
      });
    }
    return {
      trade: await this.get(caller.userId, outcome.trade.id),
      created: outcome.status === 'placed',
    };
  }

  async list(userId: string, query: TradeListQuery): Promise<Paginated<TradeDto>> {
    const { items, total } = await this.repo.page(userId, query.page, query.pageSize);
    return {
      items: items.map((t) => TradeMapper.dto(t)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async get(userId: string, id: string): Promise<TradeDto> {
    const trade = await this.repo.findForUser(userId, id);
    if (trade === null) throw new NotFoundError('Trade');
    return TradeMapper.dto(trade);
  }

  private async replay(userId: string, key: string): Promise<PlaceResult | null> {
    const existing = await this.repo.byIdempotencyKey(key);
    if (existing === null) return null;
    if (existing.userId !== userId) throw new IdempotencyKeyConflictError();
    return { trade: TradeMapper.dto(existing), created: false };
  }

  /** From a visible signal of the same symbol, or a symbol the plan covers. */
  private async assertEntitled(caller: AuthContext, dto: ManualTradeDto): Promise<void> {
    if (dto.signalId !== undefined) {
      const signal = await this.signals.visible(caller, dto.signalId);
      if (signal.symbolId !== dto.symbolId) {
        throw new ValidationError('The symbol does not match the signal', [
          { path: 'symbolId', message: 'Must be the signal’s symbol' },
        ]);
      }
      return;
    }
    const scope = await this.signals.scope(caller);
    if (scope !== 'ALL' && !scope.some((p) => p.symbolId === dto.symbolId)) {
      throw new NotFoundError('Symbol');
    }
  }
}
