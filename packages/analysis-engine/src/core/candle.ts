import { EngineError } from './errors.js';
import { PriceScale } from './price-scale.js';

/** A closed candle as it arrives from the feed: UTC open time, decimal-string prices. */
export interface Candle {
  /** Bar open time, epoch milliseconds UTC. */
  time: number;
  open: string;
  high: string;
  low: string;
  close: string;
  /** Tick volume on forex. */
  volume: number;
}

/** A candle with prices in integer points (see `PriceScale`). */
export interface Bar {
  index: number;
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/**
 * Validated, immutable list of closed candles for one symbol and timeframe,
 * oldest first. All detectors read from this.
 */
export class CandleSeries {
  private constructor(
    readonly scale: PriceScale,
    readonly bars: readonly Bar[],
  ) {}

  static fromCandles(candles: readonly Candle[], digits: number): CandleSeries {
    const scale = PriceScale.of(digits);
    const bars = candles.map((candle, index): Bar => {
      const bar: Bar = {
        index,
        time: candle.time,
        open: scale.toPoints(candle.open),
        high: scale.toPoints(candle.high),
        low: scale.toPoints(candle.low),
        close: scale.toPoints(candle.close),
        volume: candle.volume,
      };
      CandleSeries.assertValid(bar, index === 0 ? undefined : candles[index - 1]?.time);
      return bar;
    });
    return new CandleSeries(scale, bars);
  }

  /** Builds a series from bars that already use integer points (tests, resampling). */
  static fromBars(bars: readonly Omit<Bar, 'index'>[], digits: number): CandleSeries {
    const indexed = bars.map((bar, index): Bar => {
      CandleSeries.assertValid({ ...bar, index }, index === 0 ? undefined : bars[index - 1]?.time);
      return { ...bar, index };
    });
    return new CandleSeries(PriceScale.of(digits), indexed);
  }

  get length(): number {
    return this.bars.length;
  }

  at(index: number): Bar {
    const bar = this.bars[index];
    if (!bar) throw new EngineError('ENGINE_INVALID_INPUT', `No bar at index ${String(index)}`);
    return bar;
  }

  private static assertValid(bar: Bar, previousTime: number | undefined): void {
    const where = `bar ${String(bar.index)}`;
    if (!Number.isSafeInteger(bar.time)) {
      throw new EngineError('ENGINE_INVALID_INPUT', `${where}: time must be epoch milliseconds`);
    }
    if (previousTime !== undefined && bar.time <= previousTime) {
      throw new EngineError(
        'ENGINE_INVALID_INPUT',
        `${where}: candles must be in ascending time order`,
      );
    }
    if (
      bar.high < Math.max(bar.open, bar.close) ||
      bar.low > Math.min(bar.open, bar.close) ||
      bar.low > bar.high
    ) {
      throw new EngineError('ENGINE_INVALID_INPUT', `${where}: high/low do not contain open/close`);
    }
    if (!Number.isFinite(bar.volume) || bar.volume < 0) {
      throw new EngineError(
        'ENGINE_INVALID_INPUT',
        `${where}: volume must be a non-negative number`,
      );
    }
  }
}
