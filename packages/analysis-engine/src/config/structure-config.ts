import { TIMEFRAME_GROUPS, type Timeframe, type TradingStyle } from '@app/shared';
import { z } from 'zod';
import { EngineError } from '../core/errors.js';

const weightsSchema = z.record(z.string(), z.number().min(0).max(1));

/**
 * Market-structure parameters (DETECTION_RULES §1–2). Every value is
 * owner-reviewable and stored per style in `EngineConfig.params`.
 */
export const structureParamsSchema = z.object({
  /** Fractal size `n` per timeframe group (external/swing structure). */
  swingN: z
    .object({
      HTF: z.number().int().min(1).max(20).default(5),
      MTF: z.number().int().min(1).max(20).default(3),
      LTF: z.number().int().min(1).max(20).default(2),
    })
    .prefault({}),
  /** Fractal size for internal structure. */
  internalSwingN: z.number().int().min(1).max(10).default(1),
  /** Swing kept only if price moves this many ATRs away from it. */
  minSwingAtr: z.number().min(0).max(10).default(1),
  /** Significance filter for internal swings. */
  internalMinSwingAtr: z.number().min(0).max(10).default(0.5),
  atrPeriod: z.number().int().min(1).max(200).default(14),
  /** What counts as a break of a level. */
  breakBy: z.enum(['close', 'wick']).default('close'),
  /** |weighted vote| below this ⇒ neutral bias ⇒ no signal. */
  biasNeutralThreshold: z.number().min(0).max(1).default(0.3),
  /** Weight of each bias timeframe's trend, per style. Weights of a style must sum to 1. */
  biasWeights: z
    .object({
      SWING: weightsSchema.default({ MN1: 0.2, W1: 0.3, D1: 0.5 }),
      DAY: weightsSchema.default({ D1: 0.5, H12: 0.3, H6: 0.2 }),
      SCALP: weightsSchema.default({ H6: 0.6, H4: 0.4 }),
    })
    .prefault({}),
});

export type StructureParams = z.infer<typeof structureParamsSchema>;

/** Parses and checks structure params; unknown/missing values fall back to defaults. */
export class StructureConfig {
  private constructor(readonly params: StructureParams) {}

  static parse(input: unknown = {}): StructureConfig {
    const result = structureParamsSchema.safeParse(input);
    if (!result.success) {
      throw new EngineError(
        'ENGINE_INVALID_CONFIG',
        `Invalid structure params: ${result.error.message}`,
      );
    }
    for (const [style, weights] of Object.entries(result.data.biasWeights)) {
      const total = Object.values(weights).reduce((sum, w) => sum + w, 0);
      if (Math.abs(total - 1) > 1e-9) {
        throw new EngineError(
          'ENGINE_INVALID_CONFIG',
          `Bias weights for ${style} must sum to 1, got ${String(total)}`,
        );
      }
    }
    return new StructureConfig(result.data);
  }

  static defaults(): StructureConfig {
    return StructureConfig.parse({});
  }

  /** External swing fractal size for a timeframe (HTF 5, MTF 3, LTF 2 by default). */
  swingNFor(tf: Timeframe): number {
    if (TIMEFRAME_GROUPS.HTF.includes(tf)) return this.params.swingN.HTF;
    if (TIMEFRAME_GROUPS.MTF.includes(tf)) return this.params.swingN.MTF;
    return this.params.swingN.LTF;
  }

  biasWeightsFor(style: TradingStyle): Readonly<Record<string, number>> {
    return this.params.biasWeights[style];
  }
}
