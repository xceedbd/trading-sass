import type { Bar, CandleSeries } from '../core/candle.js';
import type { IDetector } from '../core/detector.js';
import type {
  Direction,
  StructureEvent,
  StructureLevel,
  StructureResult,
  SwingPoint,
  TrendState,
} from './types.js';

export interface StructureAnalyzerParams {
  breakBy: 'close' | 'wick';
}

export interface StructureAnalyzerInput {
  series: CandleSeries;
  swings: readonly SwingPoint[];
  /** Analyse bars from this index (internal structure inside the current leg). Default 0. */
  fromIndex?: number;
}

interface State {
  trend: TrendState;
  pendingHigh: SwingPoint | null;
  pendingLow: SwingPoint | null;
  protected: StructureLevel | null;
  staircase: number;
  events: StructureEvent[];
}

/**
 * Market structure from confirmed swings (DETECTION_RULES §2), bar by bar on
 * closed candles:
 *
 * - **BOS** – a bar breaks (close, or wick if configured) the latest
 *   confirmed, unbroken swing in the trend direction. From `ranging`, the
 *   first break in either direction is a BOS and sets the trend.
 * - **CHoCH** – a bar breaks the protected level against the trend; the
 *   trend flips.
 * - **Protected** – after a bullish BOS, the lowest low of the leg between
 *   the broken high and the break (the HL that produced it); after a CHoCH
 *   down, the highest high of the leg that broke (mirror for bearish).
 * - **Targeted** – the latest unbroken swing in the trend direction.
 * - **Staircase** – consecutive BOS in the trend direction where each new
 *   protected level improves on the previous one (resets on CHoCH).
 *
 * A swing is usable from the bar after `confirmedAt`, so there is no
 * look-ahead.
 */
export class StructureAnalyzer implements IDetector<StructureAnalyzerInput, StructureResult> {
  readonly name = 'StructureAnalyzer';

  constructor(private readonly params: StructureAnalyzerParams = { breakBy: 'close' }) {}

  detect({ series, swings, fromIndex = 0 }: StructureAnalyzerInput): StructureResult {
    const usable = swings
      .filter((s) => s.index >= fromIndex)
      .sort((a, b) => a.confirmedAt - b.confirmedAt);
    const swingAt = new Map(usable.map((s) => [`${s.kind}:${String(s.index)}`, s]));
    const state: State = {
      trend: 'ranging',
      pendingHigh: null,
      pendingLow: null,
      protected: null,
      staircase: 0,
      events: [],
    };
    let next = 0;
    for (let j = fromIndex; j < series.length; j++) {
      this.applyBreaks(series, series.at(j), state, swingAt);
      while (next < usable.length && usable[next]?.confirmedAt === j) {
        const swing = usable[next];
        if (swing?.kind === 'high') state.pendingHigh = swing;
        if (swing?.kind === 'low') state.pendingLow = swing;
        next++;
      }
    }
    return {
      trend: state.trend,
      swingTrend: StructureAnalyzer.swingTrend(usable),
      events: state.events,
      protected: state.protected,
      targeted: StructureAnalyzer.targeted(state),
      staircaseCount: state.staircase,
      swings: [...usable].sort((a, b) => a.index - b.index),
    };
  }

  private applyBreaks(
    series: CandleSeries,
    bar: Bar,
    state: State,
    swingAt: Map<string, SwingPoint>,
  ): void {
    const { trend } = state;
    if (trend !== 'ranging' && state.protected) {
      const against: Direction = trend === 'bullish' ? 'down' : 'up';
      if (this.breaks(bar, state.protected, against)) {
        this.record(series, bar, state, swingAt, 'CHOCH', against, state.protected);
        return;
      }
    }
    const candidates: [SwingPoint | null, Direction][] =
      trend === 'bullish'
        ? [[state.pendingHigh, 'up']]
        : trend === 'bearish'
          ? [[state.pendingLow, 'down']]
          : [
              [state.pendingHigh, 'up'],
              [state.pendingLow, 'down'],
            ];
    for (const [swing, direction] of candidates) {
      if (swing && this.breaks(bar, swing, direction)) {
        this.record(series, bar, state, swingAt, 'BOS', direction, StructureAnalyzer.level(swing));
        return;
      }
    }
  }

  private record(
    series: CandleSeries,
    bar: Bar,
    state: State,
    swingAt: Map<string, SwingPoint>,
    type: StructureEvent['type'],
    direction: Direction,
    broken: StructureLevel,
  ): void {
    const previous = type === 'BOS' && state.trend !== 'ranging' ? state.protected : null;
    // Bullish break: protected = lowest low of the leg; bearish: highest high.
    const protectedLevel = StructureAnalyzer.legExtreme(
      series,
      broken.index,
      bar.index,
      direction,
      swingAt,
    );
    if (type === 'CHOCH') {
      state.staircase = 0;
    } else {
      const improved =
        previous !== null &&
        (direction === 'up'
          ? protectedLevel.price > previous.price
          : protectedLevel.price < previous.price);
      state.staircase = improved ? state.staircase + 1 : 1;
    }
    state.trend = direction === 'up' ? 'bullish' : 'bearish';
    state.protected = protectedLevel;
    state.pendingHigh = null;
    state.pendingLow = null;
    state.events.push({
      type,
      direction,
      index: bar.index,
      time: bar.time,
      broken,
      protected: protectedLevel,
    });
  }

  private breaks(bar: Bar, level: { price: number }, direction: Direction): boolean {
    const wick = this.params.breakBy === 'wick';
    return direction === 'up'
      ? (wick ? bar.high : bar.close) > level.price
      : (wick ? bar.low : bar.close) < level.price;
  }

  /** Lowest low (up break) or highest high (down break) in bars [from, to]; first bar wins ties. */
  private static legExtreme(
    series: CandleSeries,
    from: number,
    to: number,
    direction: Direction,
    swingAt: Map<string, SwingPoint>,
  ): StructureLevel {
    let best = series.at(from);
    for (let i = from + 1; i <= to; i++) {
      const bar = series.at(i);
      if (direction === 'up' ? bar.low < best.low : bar.high > best.high) best = bar;
    }
    const kind = direction === 'up' ? 'low' : 'high';
    return {
      index: best.index,
      time: best.time,
      price: direction === 'up' ? best.low : best.high,
      source: swingAt.has(`${kind}:${String(best.index)}`) ? 'swing' : 'leg-extreme',
    };
  }

  private static level(swing: SwingPoint): StructureLevel {
    return { index: swing.index, time: swing.time, price: swing.price, source: 'swing' };
  }

  private static targeted(state: State): StructureLevel | null {
    const swing =
      state.trend === 'bullish'
        ? state.pendingHigh
        : state.trend === 'bearish'
          ? state.pendingLow
          : null;
    return swing ? StructureAnalyzer.level(swing) : null;
  }

  private static swingTrend(swings: readonly SwingPoint[]): TrendState {
    const last = (kind: SwingPoint['kind']): SwingPoint | undefined =>
      swings.findLast((s) => s.kind === kind);
    const high = last('high')?.label;
    const low = last('low')?.label;
    if (high === 'HH' && low === 'HL') return 'bullish';
    if (high === 'LH' && low === 'LL') return 'bearish';
    return 'ranging';
  }
}
