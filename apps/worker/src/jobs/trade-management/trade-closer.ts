import type { BrokerAccountInfo, BrokerDeal } from '@app/broker-gateway';
import type { IClock, Logger } from '@app/core';
import { Prisma, type TradeEventType } from '@app/database';
import type { DailyLossGuard, RiskSettingsService } from '@app/trading';
import type { INotify } from '../execution/auto-trader.js';
import type { SyncTrade, TradeManagementRepository } from './trade-management.repository.js';

const D = (v: string | Prisma.Decimal) => new Prisma.Decimal(v);
const EXITS: ReadonlySet<BrokerDeal['entry']> = new Set(['OUT', 'OUT_BY', 'INOUT']);
/** Without a deal reason, a close within this share of 1R of the SL/TP counts as hitting it. */
const NEAR_R = '0.1';

export interface TradeCloserDeps {
  logger: Logger;
  clock: IClock;
  repo: TradeManagementRepository;
  riskSettings: RiskSettingsService;
  dailyLoss: DailyLossGuard;
  notifier: INotify;
  webBaseUrl: string;
}

export interface ClosedSummary {
  type: Extract<TradeEventType, 'CLOSED_TP' | 'CLOSED_SL' | 'CLOSED_MANUAL'>;
  closePrice: string;
  profit: Prisma.Decimal;
  commission: Prisma.Decimal;
  swap: Prisma.Decimal;
  /** profit + commission + swap */
  net: Prisma.Decimal;
  closedAt: Date;
}

/**
 * Records a position that is gone from the broker (F-038): result from its
 * deals, CLOSED once (compare-and-set), then the daily loss limit and alerts
 * run only for the run that closed it.
 */
export class TradeCloser {
  constructor(private readonly deps: TradeCloserDeps) {}

  /** null while the broker has no exit deal yet (try again on the next sweep). */
  static summarize(trade: SyncTrade, deals: readonly BrokerDeal[]): ClosedSummary | null {
    const exits = deals.filter((d) => EXITS.has(d.entry));
    const last = exits.at(-1);
    if (last === undefined) return null;
    const sum = (pick: (d: BrokerDeal) => string) =>
      deals.reduce((acc, d) => acc.plus(pick(d)), D('0'));
    const profit = sum((d) => d.profit);
    const commission = sum((d) => d.commission);
    const swap = sum((d) => d.swap);
    return {
      type: TradeCloser.reason(trade, last),
      closePrice: last.price,
      profit,
      commission,
      swap,
      net: profit.plus(commission).plus(swap),
      closedAt: last.time,
    };
  }

  private static reason(trade: SyncTrade, last: BrokerDeal): ClosedSummary['type'] {
    if (last.reason === 'TP') return 'CLOSED_TP';
    if (last.reason === 'SL' || last.reason === 'STOP_OUT') return 'CLOSED_SL';
    if (last.reason === 'OTHER') return 'CLOSED_MANUAL';
    const price = D(last.price);
    const oneR = D(trade.filledPrice ?? trade.requestedEntry)
      .minus(trade.initialStopLoss ?? trade.stopLoss)
      .abs();
    const near = oneR.times(NEAR_R);
    if (price.minus(trade.takeProfit).abs().lte(near)) return 'CLOSED_TP';
    if (price.minus(trade.stopLoss).abs().lte(near)) return 'CLOSED_SL';
    return 'CLOSED_MANUAL';
  }

  /** Returns true when this run closed the trade. */
  async close(
    trade: SyncTrade,
    summary: ClosedSummary,
    accountInfo: () => Promise<BrokerAccountInfo>,
  ): Promise<boolean> {
    const { repo } = this.deps;
    const closed = await repo.transition(
      trade.id,
      trade.status,
      {
        status: 'CLOSED',
        remainingLot: 0,
        closePrice: summary.closePrice,
        profit: summary.profit.toDecimalPlaces(2),
        commission: summary.commission.toDecimalPlaces(2),
        swap: summary.swap.toDecimalPlaces(2),
        closedAt: summary.closedAt,
      },
      [
        {
          type: summary.type,
          payload: { price: summary.closePrice, net: summary.net.toFixed(2) },
        },
      ],
    );
    if (!closed) return false;
    await this.afterClose(trade, summary, accountInfo);
    return true;
  }

  /** Daily loss limit + alerts; failures here are logged, never undo the close. */
  private async afterClose(
    trade: SyncTrade,
    summary: ClosedSummary,
    accountInfo: () => Promise<BrokerAccountInfo>,
  ): Promise<void> {
    const { logger, riskSettings, dailyLoss } = this.deps;
    let currency = '';
    try {
      const info = await accountInfo();
      currency = info.currency;
      const settings = await riskSettings.get(trade.userId);
      // The balance already includes this result; the day opens with the balance before it.
      const before = D(info.balance).minus(summary.net).toFixed(2);
      const result = await dailyLoss.recordClosedTrade(
        trade.userId,
        summary.net.toFixed(2),
        before,
        settings.dailyLossLimitPct,
      );
      if (result.newlyHalted) {
        await this.notify(trade.userId, {
          type: 'RISK_HALT',
          title: 'Auto trading paused for today',
          body:
            `${result.status.haltReason ?? 'Daily loss limit reached'}. ` +
            `Auto trading resumes at ${result.status.resumesAt} (UTC).`,
          path: '/risk',
        });
      }
    } catch (error) {
      logger.error({ err: error, tradeId: trade.id }, 'daily loss not recorded for closed trade');
    }
    const outcome = { CLOSED_TP: 'take profit', CLOSED_SL: 'stop loss', CLOSED_MANUAL: 'closed' }[
      summary.type
    ];
    const net = summary.net.toFixed(2);
    await this.notify(trade.userId, {
      type: 'TRADE_CLOSED',
      title: `${trade.direction} ${trade.brokerSymbol} ${outcome}`,
      body: `Closed at ${summary.closePrice}. Result: ${net}${currency === '' ? '' : ` ${currency}`}.`,
      path: trade.signalId === null ? '/trades' : `/signals/${trade.signalId}`,
    });
  }

  private async notify(
    userId: string,
    n: { type: 'TRADE_CLOSED' | 'RISK_HALT'; title: string; body: string; path: string },
  ): Promise<void> {
    try {
      await this.deps.notifier.notify({
        userId,
        type: n.type,
        title: n.title,
        body: n.body,
        url: `${this.deps.webBaseUrl.replace(/\/+$/, '')}${n.path}`,
      });
    } catch (error) {
      this.deps.logger.error({ err: error, userId, type: n.type }, 'trade alert not stored');
    }
  }
}
