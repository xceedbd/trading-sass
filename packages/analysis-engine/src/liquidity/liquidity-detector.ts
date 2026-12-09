import type { CandleSeries } from '../core/candle.js';
import type { IDetector } from '../core/detector.js';
import { LiquidityConfig } from '../config/liquidity-config.js';
import type { SwingPoint } from '../structure/types.js';
import { EqualLevelsFinder } from './equal-levels-finder.js';
import { PoolTracker, type PoolLevel } from './pool-tracker.js';
import { TrendlineFinder } from './trendline-finder.js';
import type { LiquidityMapEntry, LiquidityPool, LiquiditySweep, LiquidityType } from './types.js';

export interface LiquidityDetectorInput {
  series: CandleSeries;
  atr: readonly (number | null)[];
  /** Confirmed swings of the timeframe (from SwingDetector). */
  swings: readonly SwingPoint[];
  /** Weight of this timeframe in the liquidity map (HTF pools matter more). Default 1. */
  timeframeWeight?: number;
}

export interface LiquidityDetection {
  pools: LiquidityPool[];
  sweeps: LiquiditySweep[];
  /** Live pools above the last close (buy-side), nearest first. */
  buySide: LiquidityMapEntry[];
  /** Live pools below the last close (sell-side), nearest first. */
  sellSide: LiquidityMapEntry[];
}

/**
 * Liquidity pools and sweeps (DETECTION_RULES §4–5): single swings, equal
 * highs/lows, trendlines; each followed until it is swept or taken. Curved
 * liquidity and inducement wait for the owner's definitions (SPEC §7).
 */
export class LiquidityDetector implements IDetector<LiquidityDetectorInput, LiquidityDetection> {
  readonly name = 'LiquidityDetector';

  constructor(private readonly config: LiquidityConfig = LiquidityConfig.defaults()) {}

  detect({ series, atr, swings, timeframeWeight = 1 }: LiquidityDetectorInput): LiquidityDetection {
    const { params } = this.config;
    const tracker = new PoolTracker(params.sweepMinAtr);
    const lastIndex = series.length - 1;
    const pools: LiquidityPool[] = [];
    // The id uses the swings that created the pool, so later touches don't change it.
    const add = (
      type: LiquidityType,
      creators: readonly SwingPoint[],
      members: readonly SwingPoint[],
      level: PoolLevel,
    ): void => {
      const indexes = members.map((s) => s.index);
      const end = tracker.track(series, atr, level);
      pools.push({
        id: `${type}:${level.side}:${String(creators[0]?.index)}-${String(creators.at(-1)?.index)}`,
        side: level.side,
        type,
        price: PoolTracker.levelAt(level, lastIndex),
        line: level.line,
        swingIndexes: indexes,
        touches: members.length,
        createdAt: level.createdAt,
        endedAt: end?.endedAt ?? null,
        outcome: end?.outcome ?? null,
      });
    };

    const grouped = new Set<number>();
    for (const group of new EqualLevelsFinder(params).find(series, atr, swings)) {
      group.swings.forEach((s) => grouped.add(s.index));
      add('equal', group.swings.slice(0, 2), group.swings, {
        side: group.side,
        createdAt: group.createdAt,
        price: group.price,
        line: null,
      });
    }
    for (const swing of swings) {
      const side = swing.kind === 'high' ? 'buy' : 'sell';
      add('swing', [swing], [swing], {
        side,
        createdAt: swing.confirmedAt,
        price: swing.price,
        line: null,
      });
    }
    for (const t of new TrendlineFinder(params).find(series, atr, swings)) {
      add('trendline', t.anchors, t.swings, {
        side: t.side,
        createdAt: t.createdAt,
        price: 0,
        line: t.line,
      });
    }
    pools.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

    const sweeps = pools
      .filter((p) => p.outcome === 'swept' && p.endedAt !== null)
      .map((p): LiquiditySweep => {
        const index = p.endedAt ?? 0;
        return {
          index,
          direction: p.side === 'buy' ? 'up' : 'down',
          poolId: p.id,
          level: PoolTracker.levelAt(p, index),
        };
      })
      .sort((a, b) => a.index - b.index || a.poolId.localeCompare(b.poolId));

    const close = series.length > 0 ? series.at(lastIndex).close : 0;
    // A swing that is part of a live equal-level group is reported through the group.
    const live = pools.filter(
      (p) => p.endedAt === null && !(p.type === 'swing' && grouped.has(p.swingIndexes[0] ?? -1)),
    );
    const entry = (p: LiquidityPool): LiquidityMapEntry => ({
      poolId: p.id,
      side: p.side,
      price: p.price,
      weight: p.touches * timeframeWeight,
    });
    const buySide = live
      .filter((p) => p.side === 'buy' && p.price > close)
      .sort((a, b) => a.price - b.price)
      .map(entry);
    const sellSide = live
      .filter((p) => p.side === 'sell' && p.price < close)
      .sort((a, b) => b.price - a.price)
      .map(entry);
    return { pools, sweeps, buySide, sellSide };
  }
}
