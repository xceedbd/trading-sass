import { Prisma } from '@app/database';

type Decimal = Prisma.Decimal;
const D = (v: string | Decimal): Decimal => new Prisma.Decimal(v);

/** What we stored about the trade. Prices and lots as decimal strings. */
export interface ManagedTrade {
  direction: 'BUY' | 'SELL';
  /** Fill price. */
  entry: string;
  /** SL at placement: 1R. */
  initialStopLoss: string;
  /** Lot at placement. */
  lot: string;
  /** Price reached 1:2 on an earlier check (stays true if price comes back). */
  tp1Hit: boolean;
}

/** What the broker reports now. */
export interface LivePosition {
  volume: string;
  /** Close price now: bid for a buy, ask for a sell. */
  currentPrice: string;
  stopLoss: string | null;
}

export interface ManagementRules {
  minVolume: string;
  volumeStep: string;
  tickSize: string;
}

export interface ManagementPlan {
  /** Price at 1:2. */
  tp1Price: string;
  /** Price is at 1:2 now or was before. */
  tp1Reached: boolean;
  /** Lots to close now (50% at 1:2); null when nothing to close. */
  closeVolume: string | null;
  /** New SL (break-even + spread); null when the SL is already there or can't move yet. */
  stopLoss: string | null;
  /** True when the trade is too small to halve (lot < 2 x min lot): SL to break-even only. */
  partialSkipped: boolean;
}

/**
 * Owner rule (DETECTION_RULES §12): at 1:2 close 50% and move the SL to
 * entry + spread; the rest runs to the final TP; below 2 x min lot only the
 * SL moves. Decided from the broker's live state on every check, so a
 * repeated check never closes twice: once the position is smaller than the
 * placed lot, the partial close is done.
 */
export class TradeManagementPolicy {
  static readonly TP1_R = 2;
  static readonly PARTIAL_FRACTION = '0.5';

  static plan(
    trade: ManagedTrade,
    position: LivePosition,
    spread: string,
    rules: ManagementRules,
  ): ManagementPlan {
    const buy = trade.direction === 'BUY';
    const entry = D(trade.entry);
    const risk = entry.minus(trade.initialStopLoss).abs();
    const tp1 = buy
      ? entry.plus(risk.times(TradeManagementPolicy.TP1_R))
      : entry.minus(risk.times(TradeManagementPolicy.TP1_R));
    const price = D(position.currentPrice);
    const reachedNow = risk.greaterThan(0) && (buy ? price.gte(tp1) : price.lte(tp1));
    const tp1Reached = risk.greaterThan(0) && (trade.tp1Hit || reachedNow);
    const plan: ManagementPlan = {
      tp1Price: tp1.toFixed(),
      tp1Reached,
      closeVolume: null,
      stopLoss: null,
      partialSkipped: false,
    };
    if (!tp1Reached) return plan;

    const lot = D(trade.lot);
    const minVolume = D(rules.minVolume);
    const step = D(rules.volumeStep);
    const half = lot.times(TradeManagementPolicy.PARTIAL_FRACTION).div(step).floor().times(step);
    plan.partialSkipped = lot.lessThan(minVolume.times(2)) || half.lessThan(minVolume);
    if (!plan.partialSkipped && D(position.volume).gte(lot)) plan.closeVolume = half.toFixed();

    const breakeven = TradeManagementPolicy.breakeven(trade.direction, entry, D(spread), rules);
    const current = position.stopLoss === null ? null : D(position.stopLoss);
    const better =
      current === null || (buy ? breakeven.greaterThan(current) : breakeven.lessThan(current));
    // MT refuses a stop on the wrong side of the price; try again on the next check.
    const valid = buy ? breakeven.lessThan(price) : breakeven.greaterThan(price);
    if (better && valid) plan.stopLoss = breakeven.toFixed();
    return plan;
  }

  /** Entry plus the spread in the trade's favour, on the tick grid (rounded away from entry). */
  static breakeven(
    direction: 'BUY' | 'SELL',
    entry: Decimal,
    spread: Decimal,
    rules: Pick<ManagementRules, 'tickSize'>,
  ): Decimal {
    const tick = D(rules.tickSize);
    const raw = direction === 'BUY' ? entry.plus(spread) : entry.minus(spread);
    const ticks = raw.div(tick);
    return (direction === 'BUY' ? ticks.ceil() : ticks.floor()).times(tick);
  }
}
