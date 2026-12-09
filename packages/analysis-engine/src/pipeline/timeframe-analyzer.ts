import { TIMEFRAME_MINUTES, type Timeframe } from '@app/shared';
import type { CandleSeries } from '../core/candle.js';
import type { IDetector } from '../core/detector.js';
import type { EngineConfig } from '../config/engine-config.js';
import { LiquidityDetector, type LiquidityDetection } from '../liquidity/liquidity-detector.js';
import {
  OrderFlowStateMachine,
  type OrderFlowResult,
} from '../orderflow/order-flow-state-machine.js';
import {
  BollingerRangeDetector,
  type BollingerRangeResult,
} from '../ranges/bollinger-range-detector.js';
import { DealingRange } from '../ranges/premium-discount.js';
import { RangeDetector } from '../ranges/range-detector.js';
import type { TradingRange } from '../ranges/types.js';
import type { Bias } from '../structure/bias-voter.js';
import {
  MarketStructureDetector,
  type MarketStructure,
} from '../structure/market-structure-detector.js';
import { ZoneDetector, type ZoneDetection } from '../zones/zone-detector.js';
import type { PriceArea } from '../zones/types.js';

export interface TimeframeAnalyzerInput {
  series: CandleSeries;
  timeframe: Timeframe;
  /** Overall HTF bias, for zone scoring (null while it is being computed). */
  htfBias?: Bias | null;
  /** Reuse a structure already computed for this series (bias timeframes). */
  structure?: MarketStructure;
}

/** Every detector's output for one timeframe. */
export interface TimeframeAnalysis {
  timeframe: Timeframe;
  series: CandleSeries;
  structure: MarketStructure;
  liquidity: LiquidityDetection;
  ranges: TradingRange[];
  bollinger: BollingerRangeResult;
  dealingRange: PriceArea | null;
  zones: ZoneDetection;
  orderFlow: OrderFlowResult;
}

/**
 * Runs the detectors of one timeframe in dependency order (DETECTION_RULES
 * §1–9): structure → liquidity → ranges → dealing range → zones (with ranges,
 * sweeps and bias) → order flow.
 */
export class TimeframeAnalyzer implements IDetector<TimeframeAnalyzerInput, TimeframeAnalysis> {
  readonly name = 'TimeframeAnalyzer';

  constructor(private readonly config: EngineConfig) {}

  /** Structure only (for the bias vote). */
  structureOf(series: CandleSeries, timeframe: Timeframe): MarketStructure {
    return new MarketStructureDetector(this.config.structure).detect({ series, timeframe });
  }

  detect({
    series,
    timeframe,
    htfBias = null,
    structure,
  }: TimeframeAnalyzerInput): TimeframeAnalysis {
    const market = structure ?? this.structureOf(series, timeframe);
    const { atr, external } = market;
    const liquidity = new LiquidityDetector(this.config.liquidity).detect({
      series,
      atr,
      swings: external.swings,
      timeframeWeight: TimeframeAnalyzer.weight(timeframe),
    });
    const ranges = new RangeDetector(this.config.range).detect({ series, atr });
    const bollinger = new BollingerRangeDetector(this.config.range).detect(series);
    const dealingRange = DealingRange.current(series, external, ranges);
    const zones = new ZoneDetector(this.config.zone).detect({
      series,
      atr,
      structure: external,
      ranges: RangeDetector.asZoneInputs(ranges, series.length - 1),
      sweeps: liquidity.sweeps.map((s) => ({ index: s.index, direction: s.direction })),
      htfBias,
      dealingRange,
    });
    const orderFlow = new OrderFlowStateMachine().detect({
      series,
      ranges,
      structure: external,
      zones: zones.zones,
    });
    return {
      timeframe,
      series,
      structure: market,
      liquidity,
      ranges,
      bollinger,
      dealingRange,
      zones,
      orderFlow,
    };
  }

  /** Liquidity-map weight: log2 of the timeframe in minutes + 1 (M1 = 1, H1 ≈ 6.9, D1 ≈ 11.5). */
  static weight(timeframe: Timeframe): number {
    return Math.log2(TIMEFRAME_MINUTES[timeframe]) + 1;
  }

  /**
   * Close time of bar `index`: the next bar's open time when there is one
   * (never earlier than the real close, so no look-ahead), else open + length.
   */
  static closeTime(series: CandleSeries, index: number, timeframe: Timeframe): number {
    const next = series.bars[index + 1];
    return next ? next.time : series.at(index).time + TIMEFRAME_MINUTES[timeframe] * 60_000;
  }
}
