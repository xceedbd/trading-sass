import type { IClock } from '@app/core';
import { Prisma, type DailyRiskState } from '@app/database';
import { TradingDay } from './trading-day.js';
import type { TradingRepository } from './trading.repository.js';

export interface DailyRiskStatus {
  tradingDay: string;
  startingBalance: string;
  realizedPnl: string;
  /** Loss (positive number) at which auto trading stops today. */
  lossLimit: string;
  halted: boolean;
  haltReason: string | null;
  /** Start of the next trading day (UTC), when a halt ends. */
  resumesAt: string;
}

export interface ClosedTradeResult {
  status: DailyRiskStatus;
  /** True only for the close that crossed the limit (send the RISK_HALT alert once). */
  newlyHalted: boolean;
}

/**
 * Daily loss limit (FR-26): the first check of a broker trading day stores
 * the starting balance; realized results of closed trades add up; once the
 * loss reaches `dailyLossLimitPct` of the starting balance, auto trading is
 * halted until the next trading day.
 */
export class DailyLossGuard {
  constructor(
    private readonly repo: TradingRepository,
    private readonly clock: IClock,
    private readonly offsetMinutes: number,
  ) {}

  /** Today's state, opening the day with `balance` if needed. */
  async today(userId: string, balance: string, limitPct: string): Promise<DailyRiskStatus> {
    return this.status(await this.open(userId, balance), limitPct);
  }

  /** Today's state without opening it (null before the first check of the day). */
  async peek(userId: string, limitPct: string): Promise<DailyRiskStatus | null> {
    const row = await this.repo.dailyState(userId, this.day());
    return row === null ? null : this.status(row, limitPct);
  }

  /** Adds a closed trade's result (profit incl. commission/swap) and halts at the limit. */
  async recordClosedTrade(
    userId: string,
    profit: string,
    balanceBefore: string,
    limitPct: string,
  ): Promise<ClosedTradeResult> {
    const opened = await this.open(userId, balanceBefore);
    let row = await this.repo.addRealized(opened.id, profit);
    let newlyHalted = false;
    if (row.haltedAt === null && DailyLossGuard.breached(row, limitPct)) {
      const reason = `Daily loss limit of ${new Prisma.Decimal(limitPct).toFixed(2)}% reached`;
      newlyHalted = await this.repo.halt(row.id, this.clock.now(), reason);
      row = (await this.repo.dailyState(userId, row.tradingDay)) ?? row;
    }
    return { status: this.status(row, limitPct), newlyHalted };
  }

  static lossLimit(startingBalance: Prisma.Decimal | string, limitPct: string): Prisma.Decimal {
    return new Prisma.Decimal(startingBalance).times(limitPct).div(100);
  }

  private static breached(row: DailyRiskState, limitPct: string): boolean {
    const limit = DailyLossGuard.lossLimit(row.startingBalance, limitPct);
    return new Prisma.Decimal(row.realizedPnl).negated().greaterThanOrEqualTo(limit);
  }

  private open(userId: string, balance: string): Promise<DailyRiskState> {
    return this.repo.openDay(userId, this.day(), balance);
  }

  private day(): Date {
    return TradingDay.of(this.clock.now(), this.offsetMinutes);
  }

  private status(row: DailyRiskState, limitPct: string): DailyRiskStatus {
    return {
      tradingDay: row.tradingDay.toISOString().slice(0, 10),
      startingBalance: new Prisma.Decimal(row.startingBalance).toFixed(2),
      realizedPnl: new Prisma.Decimal(row.realizedPnl).toFixed(2),
      lossLimit: DailyLossGuard.lossLimit(row.startingBalance, limitPct).toFixed(2),
      halted: row.haltedAt !== null,
      haltReason: row.haltReason,
      resumesAt: TradingDay.nextStart(this.clock.now(), this.offsetMinutes).toISOString(),
    };
  }
}
