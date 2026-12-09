import { z } from 'zod';
import { TRADING_STYLES, type TradingStyle } from '../enums/index.js';
import { idSchema } from './common.js';

/** Customer: the full list of followed symbols and styles (FR-16); replaces the old one. */
export const userSymbolsUpdateSchema = z.object({
  symbols: z
    .array(
      z.object({
        symbolId: idSchema,
        styles: z
          .array(z.enum(TRADING_STYLES))
          .min(1, 'Pick at least one style')
          .refine((s) => new Set(s).size === s.length, { error: 'Each style once' }),
      }),
    )
    .max(50)
    .refine((list) => new Set(list.map((s) => s.symbolId)).size === list.length, {
      error: 'Each symbol once',
    }),
});
export type UserSymbolsUpdateDto = z.output<typeof userSymbolsUpdateSchema>;

export interface UserSymbolDto {
  symbolId: string;
  name: string;
  styles: TradingStyle[];
  /** Chosen styles the plan includes; signals are sent for these. */
  activeStyles: TradingStyle[];
  /** False when the symbol is beyond the plan limit (after a downgrade). */
  entitled: boolean;
}

export interface MySymbolsDto {
  /** The subscription receives signals (TRIAL, ACTIVE or GRACE). */
  active: boolean;
  plan: {
    code: string;
    name: string;
    maxSymbols: number;
    allowedStyles: TradingStyle[];
  } | null;
  /** More symbols chosen than the plan allows: the user must pick which to keep. */
  mustChoose: boolean;
  symbols: UserSymbolDto[];
}
