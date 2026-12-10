import { z } from 'zod';
import { TRADING_STYLES, type TradingStyle } from '../enums/index.js';

/** One stored engine config version (F-041). Versions never change once saved. */
export interface EngineConfigDto {
  id: string;
  style: TradingStyle;
  version: number;
  isActive: boolean;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  /** Resolved parameters (structure, zone, liquidity, range, signal). */
  params: Record<string, unknown>;
  /** Signals produced with this version. */
  signals: number;
  backtestRuns: number;
}

export const engineConfigListQuerySchema = z.object({
  style: z.enum(TRADING_STYLES).optional(),
});

export const engineStyleParamSchema = z.object({ style: z.enum(TRADING_STYLES) });

/**
 * Save a new version. `params` is checked by the engine; missing values take
 * the defaults and the owner's floors (≥ 3 confluences, RR ≥ 1:3) can't be lowered.
 */
export const engineConfigCreateSchema = z.object({
  style: z.enum(TRADING_STYLES),
  params: z.record(z.string(), z.unknown()),
  notes: z.string().trim().max(500).optional(),
});
export type EngineConfigCreateDto = z.output<typeof engineConfigCreateSchema>;
