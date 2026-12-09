import {
  STYLE_TIMEFRAMES,
  type StyleTimeframes,
  type Timeframe,
  type TradingStyle,
} from '@app/shared';
import { CandleSeries, type Candle } from '../core/candle.js';
import type { EngineConfig } from '../config/engine-config.js';
import { EngineError } from '../core/errors.js';
import { BiasVoter, type BiasVote } from '../structure/bias-voter.js';
import type { TrendState } from '../structure/types.js';
import { ConfluenceScorer } from './confluence-scorer.js';
import type { RiskReward } from './risk-reward-calculator.js';
import { ScenarioBuilder } from './scenario-builder.js';
import { SignalBuilder } from './signal-builder.js';
import { TimeframeAnalyzer, type TimeframeAnalysis } from './timeframe-analyzer.js';
import type { Confluence, Rejection, Scenario, SignalCandidate } from './types.js';

export interface PipelineInput {
  symbol: string;
  /** Price digits of the symbol (e.g. 5 for EURUSD, 2 for XAUUSD). */
  digits: number;
  /** Closed candles per timeframe, oldest first. Timeframes outside the style are ignored. */
  candles: Partial<Record<Timeframe, readonly Candle[]>>;
  /** Current spread in points (added to the stop loss, checked against `maxSpreadPoints`). */
  spreadPoints?: number;
  /** A signal is already open for this symbol and style. */
  hasOpenSignal?: boolean;
}

export interface PipelineResult {
  style: TradingStyle;
  bias: BiasVote;
  scenario: Scenario | null;
  confluences: Confluence[];
  riskReward: RiskReward | null;
  signal: SignalCandidate | null;
  /** Empty when a signal was produced. */
  rejections: Rejection[];
  analyses: ReadonlyMap<Timeframe, TimeframeAnalysis>;
}

/**
 * One trading style's run of the owner's 5 steps (DETECTION_RULES §11):
 * HTF bias → POI → LTF confirmation → scenario & entry → targets, then the
 * signal filters. Pure: the same candles and config always give the same
 * result, live or in a backtest.
 */
export abstract class StylePipeline {
  abstract readonly style: TradingStyle;
  protected readonly analyzer: TimeframeAnalyzer;

  constructor(protected readonly config: EngineConfig) {
    this.analyzer = new TimeframeAnalyzer(config);
  }

  static for(config: EngineConfig): StylePipeline {
    switch (config.style) {
      case 'SCALP':
        return new ScalpPipeline(config);
      case 'DAY':
        return new DayPipeline(config);
      case 'SWING':
        return new SwingPipeline(config);
    }
  }

  get timeframes(): StyleTimeframes {
    return STYLE_TIMEFRAMES[this.style];
  }

  run(input: PipelineInput): PipelineResult {
    if (this.config.style !== this.style) {
      throw new EngineError(
        'ENGINE_INVALID_CONFIG',
        `Config is for ${this.config.style}, not ${this.style}`,
      );
    }
    const spreadPoints = input.spreadPoints ?? 0;
    const series = this.seriesOf(input);
    const analyses = new Map<Timeframe, TimeframeAnalysis>();

    const trends: Partial<Record<Timeframe, TrendState>> = {};
    const biasStructures = new Map(
      this.timeframes.bias.flatMap((tf) => {
        const s = series.get(tf);
        if (!s) return [];
        const structure = this.analyzer.structureOf(s, tf);
        trends[tf] = structure.external.trend;
        return [[tf, structure] as const];
      }),
    );
    const bias = new BiasVoter(this.config.structure).detect({ style: this.style, trends });
    for (const [tf, s] of series) {
      const structure = biasStructures.get(tf);
      analyses.set(
        tf,
        this.analyzer.detect({
          series: s,
          timeframe: tf,
          htfBias: bias.bias,
          ...(structure ? { structure } : {}),
        }),
      );
    }

    const used = this.usedTimeframes(series);
    const empty = {
      style: this.style,
      bias,
      confluences: [],
      riskReward: null,
      signal: null,
      analyses,
    };
    const outcome = new ScenarioBuilder(this.config).build({
      bias,
      timeframes: this.timeframes,
      analyses,
      spreadPoints,
    });
    if ('rejection' in outcome)
      return { ...empty, scenario: null, rejections: [outcome.rejection] };

    const { scenario } = outcome;
    const poiTf = analyses.get(scenario.poiTimeframe);
    const entryTf = analyses.get(scenario.entryTimeframe);
    if (!poiTf || !entryTf)
      throw new EngineError('ENGINE_INVALID_INPUT', 'Scenario timeframe missing');
    const confluences = new ConfluenceScorer(this.config.range.params.extremePct).score({
      scenario,
      poiTf,
      entryTf,
    });
    const built = new SignalBuilder(this.config).build({
      symbol: input.symbol,
      scenario,
      confluences,
      entryTf,
      timeframes: used,
      spreadPoints,
      hasOpenSignal: input.hasOpenSignal ?? false,
    });
    return {
      ...empty,
      scenario,
      confluences,
      riskReward: built.riskReward,
      signal: built.signal,
      rejections: built.rejections,
    };
  }

  private seriesOf(input: PipelineInput): Map<Timeframe, CandleSeries> {
    const { bias, structure, entry } = this.timeframes;
    const map = new Map<Timeframe, CandleSeries>();
    for (const tf of [...bias, ...structure, ...entry]) {
      const candles = input.candles[tf];
      if (candles && candles.length > 0)
        map.set(tf, CandleSeries.fromCandles(candles, input.digits));
    }
    return map;
  }

  private usedTimeframes(series: ReadonlyMap<Timeframe, CandleSeries>): StyleTimeframes {
    const has = (tf: Timeframe): boolean => series.has(tf);
    const { bias, structure, entry } = this.timeframes;
    return { bias: bias.filter(has), structure: structure.filter(has), entry: entry.filter(has) };
  }
}

/** Scalp: bias H6/H4, structure M30, entry M5–M1. */
export class ScalpPipeline extends StylePipeline {
  readonly style = 'SCALP' as const;
}

/** Day: bias D1/H12/H6, structure H1/M30, entry M15/M5. */
export class DayPipeline extends StylePipeline {
  readonly style = 'DAY' as const;
}

/** Swing: bias MN1/W1/D1, entry H4/H1. */
export class SwingPipeline extends StylePipeline {
  readonly style = 'SWING' as const;
}
