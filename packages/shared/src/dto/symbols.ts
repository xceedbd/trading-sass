import { z } from 'zod';
import { decimalString } from './common.js';

export const ASSET_CLASSES = ['FX', 'METAL', 'INDEX', 'CRYPTO', 'ENERGY'] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

/** Broker symbol names: letters, digits and the usual suffix characters (XAUUSDm, US30.cash). */
const brokerSymbolName = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9._#+-]{1,32}$/, 'Use the symbol name exactly as the broker shows it');

const symbolFields = {
  description: z.string().trim().max(128).nullable(),
  assetClass: z.enum(ASSET_CLASSES),
  digits: z.number().int().min(0).max(8),
  pipSize: decimalString({ maxDecimals: 6, positive: true }),
  contractSize: decimalString({ maxDecimals: 4, positive: true }),
  /** Name on the data-feed account (e.g. XAUUSDm on Exness Standard). */
  feedSymbol: brokerSymbolName,
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0),
};

/** Admin: add a symbol to the platform list (FR-15). */
export const symbolCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{3,32}$/, 'Use the plain symbol name, e.g. XAUUSD'),
  ...symbolFields,
  description: symbolFields.description.optional(),
  isActive: symbolFields.isActive.default(true),
  sortOrder: symbolFields.sortOrder.default(0),
});
export type SymbolCreateDto = z.output<typeof symbolCreateSchema>;

/** Admin: change a symbol. The name can't change (signals and trades refer to it). */
export const symbolUpdateSchema = z
  .object(symbolFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type SymbolUpdateDto = z.output<typeof symbolUpdateSchema>;

/** "0.01" → 1n (hundredths), compared without floats (CLAUDE.md §4.7). */
const hundredths = (value: string): bigint => {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
};

/** Admin: how one broker server names this symbol, and its lot rules. */
export const symbolMapUpsertSchema = z
  .object({
    brokerServer: z.string().trim().min(2).max(128),
    brokerSymbol: brokerSymbolName,
    minLot: decimalString({ maxDecimals: 2, positive: true }).default('0.01'),
    maxLot: decimalString({ maxDecimals: 2, positive: true }).default('100'),
    lotStep: decimalString({ maxDecimals: 2, positive: true }).default('0.01'),
    stopsLevelPts: z.number().int().min(0).max(100_000).default(0),
  })
  .refine((v) => hundredths(v.minLot) <= hundredths(v.maxLot), {
    path: ['maxLot'],
    error: 'Max lot must be at least the min lot',
  });
export type SymbolMapUpsertDto = z.output<typeof symbolMapUpsertSchema>;

export interface SymbolDto {
  id: string;
  name: string;
  description: string | null;
  assetClass: AssetClass;
  digits: number;
  pipSize: string;
  contractSize: string;
  feedSymbol: string;
  isActive: boolean;
  sortOrder: number;
}

export interface SymbolMapDto {
  id: string;
  symbolId: string;
  brokerServer: string;
  brokerSymbol: string;
  minLot: string;
  maxLot: string;
  lotStep: string;
  stopsLevelPts: number;
}

/** A symbol with its per-broker names (admin view). */
export interface SymbolWithMapsDto extends SymbolDto {
  maps: SymbolMapDto[];
}
