import {
  EngineConfig,
  StylePipeline,
  type Candle,
  type PipelineResult,
} from '@app/analysis-engine';
import { CandleWindow, DEFAULT_LOOKBACK_BARS } from '@app/backtester';
import type { Logger } from '@app/core';
import type { Signal } from '@app/database';
import {
  STYLE_TIMEFRAMES,
  TIMEFRAME_MINUTES,
  TRADING_STYLES,
  type Timeframe,
  type TradingStyle,
} from '@app/shared';
import type { ActiveEngineConfig, AnalysisSymbol, NewSignal } from './analysis.repository.js';
import type { ICandleSource } from '../candle-source.js';
import type { SignalTracker, TrackResult } from './signal-tracker.js';

export interface IAnalysisStore {
  findSymbol(id: string): Promise<AnalysisSymbol | null>;
  activeConfig(style: TradingStyle): Promise<ActiveEngineConfig | null>;
  hasOpenSignal(symbolId: string, style: TradingStyle): Promise<boolean>;
  createSignal(signal: NewSignal): Promise<Signal | null>;
}

/** Told about every newly stored signal (F-029: queue its AI explanation). */
export interface ISignalListener {
  signalCreated(signalId: string): Promise<void>;
}

export interface AnalysisServiceOptions {
  lookbackBars?: number;
  listener?: ISignalListener;
}

export interface CandleClosed {
  symbolId: string;
  timeframe: Timeframe;
  /** Open time of the closed candle. */
  time: Date;
}

export interface StyleRun {
  style: TradingStyle;
  /** Signal id when one was stored; rejection codes otherwise. */
  signalId: string | null;
  duplicate: boolean;
  rejections: string[];
}

export interface AnalysisResult {
  tracked: TrackResult | null;
  styles: StyleRun[];
}

/**
 * Style whose engine runs at the close of this timeframe: the finest entry
 * timeframe (SCALP M1, DAY M5, SWING H1), the same decision points as the
 * backtester, so live signals match backtests.
 */
export const decisionTimeframe = (style: TradingStyle): Timeframe => {
  const entry = [...STYLE_TIMEFRAMES[style].entry];
  entry.sort((a, b) => TIMEFRAME_MINUTES[a] - TIMEFRAME_MINUTES[b]);
  const finest = entry[0];
  if (!finest) throw new Error(`Style ${style} has no entry timeframe`);
  return finest;
};

/**
 * Handles one `candle.closed` event (F-028): an M1 close moves open signals
 * along their lifecycle; the close of a style's decision timeframe runs that
 * style's pipeline on the last `lookbackBars` closed candles of each of its
 * timeframes and stores a new signal (unique `dedupeKey`, so a re-delivered
 * event never creates a second one).
 */
export class AnalysisService {
  private readonly lookbackBars: number;
  private readonly listener: ISignalListener | null;

  constructor(
    private readonly logger: Logger,
    private readonly store: IAnalysisStore,
    private readonly candles: ICandleSource,
    private readonly tracker: SignalTracker,
    options: AnalysisServiceOptions = {},
  ) {
    this.lookbackBars = options.lookbackBars ?? DEFAULT_LOOKBACK_BARS;
    this.listener = options.listener ?? null;
  }

  async onCandleClosed(event: CandleClosed): Promise<AnalysisResult> {
    const symbol = await this.store.findSymbol(event.symbolId);
    if (!symbol) return { tracked: null, styles: [] };
    const closeTime = CandleWindow.closeTime(event.time.getTime(), event.timeframe);

    let tracked: TrackResult | null = null;
    if (event.timeframe === 'M1') {
      const [bar] = await this.candles.range(symbol.id, 'M1', event.time, new Date(closeTime));
      if (bar) {
        tracked = await this.tracker.track(symbol, { ...bar, closeTime: new Date(closeTime) });
      }
    }

    const styles: StyleRun[] = [];
    if (symbol.isActive) {
      for (const style of TRADING_STYLES) {
        if (decisionTimeframe(style) !== event.timeframe) continue;
        const run = await this.runStyle(symbol, style, closeTime);
        if (run) styles.push(run);
      }
    }
    return { tracked, styles };
  }

  private async runStyle(
    symbol: AnalysisSymbol,
    style: TradingStyle,
    time: number,
  ): Promise<StyleRun | null> {
    const row = await this.store.activeConfig(style);
    if (!row) {
      this.logger.warn({ style }, 'no active engine config');
      return null;
    }
    const config = EngineConfig.parse({
      style: row.style,
      version: row.version,
      params: row.params,
    });
    const result = StylePipeline.for(config).run({
      symbol: symbol.name,
      digits: symbol.digits,
      candles: await this.load(symbol.id, style, time),
      hasOpenSignal: await this.store.hasOpenSignal(symbol.id, style),
    });
    const base = { style, rejections: result.rejections.map((r) => r.code) };
    if (!result.signal) return { ...base, signalId: null, duplicate: false };
    const stored = await this.store.createSignal({
      symbolId: symbol.id,
      engineConfigId: row.id,
      candidate: result.signal,
      snapshot: AnalysisService.snapshot(result, row.version),
    });
    if (stored) {
      this.logger.info(
        { signalId: stored.id, symbol: symbol.name, style, direction: stored.direction },
        'signal created',
      );
      await this.listener?.signalCreated(stored.id);
    }
    return { ...base, signalId: stored?.id ?? null, duplicate: stored === null };
  }

  /** Last `lookbackBars` candles closed at `time`, per style timeframe (as in the backtester). */
  private async load(
    symbolId: string,
    style: TradingStyle,
    time: number,
  ): Promise<Partial<Record<Timeframe, Candle[]>>> {
    const { bias, structure, entry } = STYLE_TIMEFRAMES[style];
    const out: Partial<Record<Timeframe, Candle[]>> = {};
    for (const tf of [...bias, ...structure, ...entry]) {
      const minutes = tf === 'MN1' ? 31 * 1_440 : TIMEFRAME_MINUTES[tf];
      const from = new Date(time - this.lookbackBars * minutes * 60_000 * 2);
      const rows = await this.candles.range(symbolId, tf, from, new Date(time));
      const candles = rows.map((c) => ({
        time: c.time.getTime(),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      }));
      out[tf] = new CandleWindow(tf, candles).closedAt(time, this.lookbackBars);
    }
    return out;
  }

  /** What the signal was built from (chart replay, audit, AI explanation grounding). */
  static snapshot(result: PipelineResult, configVersion: number): Record<string, unknown> {
    const s = result.scenario;
    const tf = s ? result.analyses.get(s.poiTimeframe) : undefined;
    const price = (points: number): string | null => tf?.series.scale.toPrice(points) ?? null;
    return {
      configVersion,
      bias: result.bias,
      scenario: s && {
        poiTimeframe: s.poiTimeframe,
        poi: {
          id: s.poi.id,
          kind: s.poi.kind,
          top: price(s.poi.top),
          bottom: price(s.poi.bottom),
          score: s.poi.score,
        },
        entryTimeframe: s.entryTimeframe,
        entryZoneId: s.entryZone.id,
        trigger: { type: s.trigger.type, direction: s.trigger.direction, time: s.trigger.time },
        sweep: s.sweep && { poolId: s.sweep.poolId },
        target: { ...s.target, price: price(s.target.price) },
      },
      riskReward: result.riskReward && {
        risk: result.riskReward.risk,
        reward: result.riskReward.reward,
        ratio: result.riskReward.ratio,
      },
    };
  }
}
