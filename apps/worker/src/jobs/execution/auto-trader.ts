import { BrokerTradeRejectedError, type IBrokerGateway } from '@app/broker-gateway';
import { AppError, type IClock, type Logger } from '@app/core';
import { Prisma } from '@app/database';
import type { NotificationEvent, NotifyResult } from '@app/notifications';
import type { SignalStatus, TradingStyle } from '@app/shared';
import {
  OrderUnconfirmedError,
  type OrderPlacer,
  type RiskBlock,
  type RiskGate,
  type RiskSettingsService,
  type TradePlanner,
  type TradeStore,
} from '@app/trading';
import type { ExecutionRepository } from './execution.repository.js';

export type SkipReason =
  | 'NO_GATEWAY'
  | 'ACCOUNT_OFF'
  | 'LIVE_ACCOUNT'
  | 'SIGNAL_CLOSED'
  | 'NOT_ENTITLED'
  | 'DUPLICATE'
  | 'PAST_STOP'
  | 'NO_RATE'
  | 'BELOW_MIN_LOT'
  | 'INVALID_INPUT'
  | RiskBlock;

export type ExecutionOutcome =
  | { status: 'placed'; tradeId: string }
  | { status: 'skipped'; reasons: SkipReason[] }
  | { status: 'rejected' | 'unconfirmed'; tradeId: string | null };

export interface IEntitlementCheck {
  isEntitled(userId: string, symbolId: string, style: TradingStyle): Promise<boolean>;
}

export interface INotify {
  notify(event: NotificationEvent): Promise<NotifyResult>;
}

export interface AutoTraderDeps {
  logger: Logger;
  clock: IClock;
  repo: ExecutionRepository;
  entitlements: IEntitlementCheck;
  riskSettings: RiskSettingsService;
  riskGate: RiskGate;
  planner: TradePlanner;
  placer: OrderPlacer;
  trades: TradeStore;
  notifier: INotify;
  gateway: IBrokerGateway | null;
  allowLiveTrading: boolean;
  webBaseUrl: string;
}

const OPEN: readonly SignalStatus[] = ['PENDING', 'TRIGGERED'];

/**
 * One automatic order for one signal on one account (F-037, ARCHITECTURE §C).
 * Every check runs again at execution time (the account, plan and settings
 * may have changed since dispatch). The trade key `auto:<account>:<signal>`
 * is stored before the order goes out, so a retried or duplicated job never
 * sends a second order. Business outcomes are returned, never thrown: only
 * failures before an order exists throw (and the job retries safely).
 */
export class AutoTrader {
  constructor(private readonly deps: AutoTraderDeps) {}

  static idempotencyKey(accountId: string, signalId: string): string {
    return `auto:${accountId}:${signalId}`;
  }

  async execute(accountId: string, signalId: string): Promise<ExecutionOutcome> {
    const { repo, gateway } = this.deps;
    if (gateway === null) return skip('NO_GATEWAY');
    const account = await repo.account(accountId);
    if (
      account === null ||
      account.deletedAt !== null ||
      !account.autoTradeEnabled ||
      account.accessType !== 'TRADING' ||
      account.status !== 'CONNECTED' ||
      account.providerAccountId === null
    ) {
      return skip('ACCOUNT_OFF');
    }
    if (!account.isDemo && !this.deps.allowLiveTrading) return skip('LIVE_ACCOUNT');

    const signal = await repo.signal(signalId);
    if (
      signal === null ||
      !OPEN.includes(signal.status) ||
      signal.expiresAt.getTime() <= this.deps.clock.now().getTime()
    ) {
      return skip('SIGNAL_CLOSED');
    }
    const userId = account.userId;
    const entitled =
      (await repo.canAutoTrade(userId)) &&
      (await this.deps.entitlements.isEntitled(userId, signal.symbolId, signal.style));
    if (!entitled) return skip('NOT_ENTITLED');

    const key = AutoTrader.idempotencyKey(account.id, signal.id);
    if ((await this.deps.trades.byIdempotencyKey(key)) !== null) return skip('DUPLICATE');

    const settings = await this.deps.riskSettings.get(userId);
    const brokerSymbol = await repo.brokerSymbol(
      signal.symbolId,
      account.server,
      signal.symbol.name,
    );
    const entry = new Prisma.Decimal(signal.entry).toFixed();
    const stopLoss = new Prisma.Decimal(signal.stopLoss).toFixed();
    const takeProfit = new Prisma.Decimal(signal.takeProfitFinal).toFixed();
    const plan = await this.deps.planner.plan({
      gateway,
      providerAccountId: account.providerAccountId,
      brokerSymbol,
      symbolName: signal.symbol.name,
      direction: signal.direction,
      entry,
      stopLoss,
      riskPercent: settings.riskPercent,
    });
    const blocks = await this.deps.riskGate.check({
      userId,
      style: signal.style,
      balance: plan.info.balance,
      openTrades: await this.deps.trades.countLive(userId),
      spreadPoints: plan.spreadPoints,
      settings,
    });
    if (blocks.length > 0) return { status: 'skipped', reasons: blocks };
    if (!plan.sizing.ok) return skip(plan.sizing.reason);

    const lot = plan.sizing.lot;
    try {
      const outcome = await this.deps.placer.place({
        gateway,
        providerAccountId: account.providerAccountId,
        trade: {
          userId,
          brokerAccountId: account.id,
          signalId: signal.id,
          symbolId: signal.symbolId,
          source: 'AUTO',
          direction: signal.direction,
          orderType: plan.orderType,
          brokerSymbol,
          lot,
          remainingLot: lot,
          requestedEntry: plan.fillAt,
          stopLoss,
          takeProfit,
          riskPercent: plan.sizing.riskPercent,
          riskAmount: plan.sizing.riskAmount,
          idempotencyKey: key,
        },
        order: {
          symbol: brokerSymbol,
          direction: signal.direction,
          orderType: plan.orderType,
          volume: lot,
          ...(plan.orderType === 'MARKET' ? {} : { openPrice: plan.fillAt }),
          stopLoss,
          takeProfit,
        },
      });
      if (outcome.status === 'duplicate') return skip('DUPLICATE');
      await this.notifyOpened(userId, signal.id, {
        direction: signal.direction,
        lot,
        symbol: signal.symbol.name,
        pending: plan.orderType !== 'MARKET',
        price: plan.fillAt,
      });
      return { status: 'placed', tradeId: outcome.trade.id };
    } catch (error) {
      if (error instanceof OrderUnconfirmedError) {
        return { status: 'unconfirmed', tradeId: error.tradeId };
      }
      if (error instanceof BrokerTradeRejectedError) {
        this.deps.logger.warn(
          { accountId, signalId, retcode: error.retcode },
          'auto order rejected',
        );
        return { status: 'rejected', tradeId: null };
      }
      if (error instanceof AppError && error.statusCode < 500) {
        // Refused before reaching the market (stored as REJECTED by OrderPlacer).
        this.deps.logger.warn({ accountId, signalId, code: error.code }, 'auto order refused');
        return { status: 'rejected', tradeId: null };
      }
      throw error;
    }
  }

  private async notifyOpened(
    userId: string,
    signalId: string,
    t: { direction: string; lot: string; symbol: string; pending: boolean; price: string },
  ): Promise<void> {
    try {
      await this.deps.notifier.notify({
        userId,
        type: 'TRADE_OPENED',
        title: `Auto trade: ${t.direction} ${t.lot} ${t.symbol}`,
        body: t.pending
          ? `Pending ${t.direction.toLowerCase()} order placed at ${t.price}.`
          : `${t.direction === 'BUY' ? 'Bought' : 'Sold'} at about ${t.price}.`,
        url: `${this.deps.webBaseUrl.replace(/\/+$/, '')}/signals/${signalId}`,
        signalId,
      });
    } catch (error) {
      // The order stands; a missing alert must not fail (and retry) the job.
      this.deps.logger.error({ err: error, signalId }, 'trade alert not stored');
    }
  }
}

const skip = (reason: SkipReason): ExecutionOutcome => ({ status: 'skipped', reasons: [reason] });
