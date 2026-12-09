import { z } from 'zod';
import { EngineError } from '../core/errors.js';

/** Liquidity parameters (DETECTION_RULES §4–5). Owner-reviewable. */
export const liquidityParamsSchema = z.object({
  /** Swings within this many ATRs are "equal" (EQH/EQL). */
  eqToleranceAtr: z.number().min(0).max(5).default(0.1),
  /** Optional fixed tolerance in points (e.g. N pips); the larger of the two is used. */
  eqTolerancePoints: z.number().int().min(0).default(0),
  /** Max distance of a swing from the trendline, in ATRs. */
  trendlineMaxDevAtr: z.number().min(0).max(5).default(0.15),
  trendlineMinTouches: z.number().int().min(3).max(20).default(3),
  /** A wick must trade this many ATRs beyond a level, then close back, to be a sweep. */
  sweepMinAtr: z.number().min(0).max(5).default(0.1),
});

export type LiquidityParams = z.infer<typeof liquidityParamsSchema>;

export class LiquidityConfig {
  private constructor(readonly params: LiquidityParams) {}

  static parse(input: unknown = {}): LiquidityConfig {
    const result = liquidityParamsSchema.safeParse(input);
    if (!result.success) {
      throw new EngineError(
        'ENGINE_INVALID_CONFIG',
        `Invalid liquidity params: ${result.error.message}`,
      );
    }
    return new LiquidityConfig(result.data);
  }

  static defaults(): LiquidityConfig {
    return LiquidityConfig.parse({});
  }
}
