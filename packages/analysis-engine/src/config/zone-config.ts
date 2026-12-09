import { z } from 'zod';
import { EngineError } from '../core/errors.js';

/** Supply & demand parameters (DETECTION_RULES §3, §9). Owner-reviewable. */
export const zoneParamsSchema = z.object({
  /** Impulse = net body move ≥ this many ATRs … */
  impulseAtr: z.number().min(0).max(20).default(1.5),
  /** … within at most this many candles. */
  maxImpulseCandles: z.number().int().min(1).max(10).default(3),
  /** `auto`: multi-candle base when one exists (2..maxBaseCandles small candles), else single. */
  pivotMode: z.enum(['single', 'multi', 'auto']).default('auto'),
  maxBaseCandles: z.number().int().min(2).max(20).default(5),
  /** A base candle's range must be ≤ this many ATRs. */
  baseCandleMaxAtr: z.number().min(0).max(10).default(0.6),
  /** Single-candle zone bounds. */
  zoneBounds: z.enum(['body', 'wick', 'bodyToWick']).default('bodyToWick'),
  fvgMinAtr: z.number().min(0).max(10).default(0.2),
  /** An FVG is filled once price trades through this % of it. */
  fvgFillPct: z.union([z.literal(50), z.literal(100)]).default(50),
  /** A zone is mitigated once price trades through this % of it. */
  mitigationPct: z.number().min(1).max(100).default(50),
  /** POIs: fresh zones, or tested at most this many times. */
  maxTests: z.number().int().min(0).max(10).default(1),
  /** Candles at the end of a range that form the internal-range zone. */
  internalRangeCandles: z.number().int().min(1).max(50).default(5),
  /** A sweep counts for a zone if it happened this many bars before its base, or later up to creation. */
  sweepLookback: z.number().int().min(0).max(200).default(10),
  /** Zone quality score weights (sum 100). */
  scoreWeights: z
    .object({
      createdBos: z.number().min(0).default(25),
      leftFvg: z.number().min(0).default(20),
      sweptLiquidity: z.number().min(0).default(20),
      premiumDiscount: z.number().min(0).default(15),
      htfAlignment: z.number().min(0).default(10),
      freshness: z.number().min(0).default(10),
    })
    .prefault({}),
});

export type ZoneParams = z.infer<typeof zoneParamsSchema>;

export class ZoneConfig {
  private constructor(readonly params: ZoneParams) {}

  static parse(input: unknown = {}): ZoneConfig {
    const result = zoneParamsSchema.safeParse(input);
    if (!result.success) {
      throw new EngineError(
        'ENGINE_INVALID_CONFIG',
        `Invalid zone params: ${result.error.message}`,
      );
    }
    const total = Object.values(result.data.scoreWeights).reduce((sum, w) => sum + w, 0);
    if (total !== 100) {
      throw new EngineError(
        'ENGINE_INVALID_CONFIG',
        `Zone score weights must sum to 100, got ${String(total)}`,
      );
    }
    return new ZoneConfig(result.data);
  }

  static defaults(): ZoneConfig {
    return ZoneConfig.parse({});
  }
}
