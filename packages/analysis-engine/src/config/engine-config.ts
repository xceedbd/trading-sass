import { SIGNAL_RULES, TRADE_MANAGEMENT, TRADING_STYLES, type TradingStyle } from '@app/shared';
import { z } from 'zod';
import { EngineError } from '../core/errors.js';
import { LiquidityConfig, type LiquidityParams } from './liquidity-config.js';
import { RangeConfig, type RangeParams } from './range-config.js';
import { StructureConfig, type StructureParams } from './structure-config.js';
import { ZoneConfig, type ZoneParams } from './zone-config.js';

/**
 * Signal parameters (DETECTION_RULES §11). The owner's rules are floors:
 * `minConfluences` can't go below 3 and `minRiskReward` below 3
 * (CLAUDE.md §7); they can only be made stricter.
 */
export const signalParamsSchema = z.object({
  /** Entry at the near edge of the LTF entry zone, or at its 50 %. */
  entryMode: z.enum(['edge', 'mid']).default('edge'),
  /** Stop-loss buffer beyond the zone extreme / sweep wick, in ATRs of the entry timeframe. */
  slBufferAtr: z.number().min(0).max(5).default(0.1),
  minConfluences: z.number().int().min(SIGNAL_RULES.minConfluences).max(20).default(3),
  minRiskReward: z.number().min(SIGNAL_RULES.minRiskReward).max(50).default(3),
  /** Reject when the current spread (points) is wider; null = no spread filter. */
  maxSpreadPoints: z.number().int().min(0).nullable().default(null),
  /** The LTF CHoCH/BOS must be within this many entry-timeframe bars of the last bar. */
  triggerMaxAgeBars: z.number().int().min(1).max(1000).default(30),
  /** A pending signal expires if the entry isn't hit within this many minutes. */
  expiryMinutes: z
    .object({
      SCALP: z.number().int().min(1).default(120),
      DAY: z.number().int().min(1).default(720),
      SWING: z.number().int().min(1).default(7200),
    })
    .prefault({}),
});

export type SignalParams = z.infer<typeof signalParamsSchema>;

export const engineConfigSchema = z.object({
  style: z.enum(TRADING_STYLES),
  version: z.number().int().min(1).default(1),
  params: z
    .object({
      structure: z.unknown().optional(),
      zone: z.unknown().optional(),
      liquidity: z.unknown().optional(),
      range: z.unknown().optional(),
      signal: z.unknown().optional(),
    })
    .prefault({}),
});

export type EngineConfigInput = z.input<typeof engineConfigSchema>;

/** The full, resolved parameter set of one config (stored as `EngineConfig.params`). */
export interface EngineParams {
  structure: StructureParams;
  zone: ZoneParams;
  liquidity: LiquidityParams;
  range: RangeParams;
  signal: SignalParams;
}

/**
 * One versioned engine configuration for a trading style (the `EngineConfig`
 * table: `style`, `version`, `params` JSON). Composes every detector's
 * config; missing params use the defaults. Signals and backtests record the
 * version that produced them.
 */
export class EngineConfig {
  /** Fixed owner rule: TP1 (partial close) at 1:2. Not configurable. */
  readonly tp1R: number = TRADE_MANAGEMENT.partialCloseAtR;

  private constructor(
    readonly style: TradingStyle,
    readonly version: number,
    readonly structure: StructureConfig,
    readonly zone: ZoneConfig,
    readonly liquidity: LiquidityConfig,
    readonly range: RangeConfig,
    readonly signal: SignalParams,
  ) {}

  static parse(input: unknown): EngineConfig {
    const parsed = engineConfigSchema.safeParse(input);
    if (!parsed.success) {
      throw new EngineError(
        'ENGINE_INVALID_CONFIG',
        `Invalid engine config: ${parsed.error.message}`,
      );
    }
    const { style, version, params } = parsed.data;
    const signal = signalParamsSchema.safeParse(params.signal ?? {});
    if (!signal.success) {
      throw new EngineError(
        'ENGINE_INVALID_CONFIG',
        `Invalid signal params: ${signal.error.message}`,
      );
    }
    return new EngineConfig(
      style,
      version,
      StructureConfig.parse(params.structure ?? {}),
      ZoneConfig.parse(params.zone ?? {}),
      LiquidityConfig.parse(params.liquidity ?? {}),
      RangeConfig.parse(params.range ?? {}),
      signal.data,
    );
  }

  static defaults(style: TradingStyle): EngineConfig {
    return EngineConfig.parse({ style });
  }

  /** Every parameter with defaults filled in: what this config actually runs with. */
  toParams(): EngineParams {
    return {
      structure: this.structure.params,
      zone: this.zone.params,
      liquidity: this.liquidity.params,
      range: this.range.params,
      signal: this.signal,
    };
  }

  get expiryMinutes(): number {
    return this.signal.expiryMinutes[this.style];
  }
}
