import { z } from 'zod';
import { EngineError } from '../core/errors.js';

/** Range and Bollinger parameters (DETECTION_RULES §6–7). Owner-reviewable. */
export const rangeParamsSchema = z.object({
  minRangeCandles: z.number().int().min(5).max(500).default(20),
  /** Times the high and the low must each be touched. */
  minTouches: z.number().int().min(1).max(10).default(2),
  /** A bar "touches" a boundary when its wick is within this many ATRs of it (proposed). */
  touchToleranceAtr: z.number().min(0).max(2).default(0.1),
  rangeMaxAtr: z.number().min(0.5).max(50).default(6),
  /** A deviation trades outside by at most this % of the range height … */
  deviationMaxPct: z.number().min(1).max(100).default(25),
  /** … and closes back inside within this many candles. */
  deviationMaxCandles: z.number().int().min(1).max(20).default(3),
  /** Extreme premium above 100 − x %, extreme discount below x %. */
  extremePct: z.number().min(1).max(49).default(25),
  bollinger: z
    .object({
      period: z.number().int().min(2).max(200).default(20),
      stdDev: z.number().min(0.5).max(5).default(2),
      /** Ranging regime when band width is in the lowest `regimePercentile` % of the last `regimeLookback` bars. */
      regimeLookback: z.number().int().min(10).max(1000).default(100),
      regimePercentile: z.number().min(1).max(99).default(30),
      /** Close back inside within this many candles after a close outside. */
      reentryMaxCandles: z.number().int().min(1).max(10).default(1),
    })
    .prefault({}),
});

export type RangeParams = z.infer<typeof rangeParamsSchema>;

export class RangeConfig {
  private constructor(readonly params: RangeParams) {}

  static parse(input: unknown = {}): RangeConfig {
    const result = rangeParamsSchema.safeParse(input);
    if (!result.success) {
      throw new EngineError(
        'ENGINE_INVALID_CONFIG',
        `Invalid range params: ${result.error.message}`,
      );
    }
    return new RangeConfig(result.data);
  }

  static defaults(): RangeConfig {
    return RangeConfig.parse({});
  }
}
