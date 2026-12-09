import { z } from 'zod';
import { RISK_LIMITS } from '../constants/trading.js';
import {
  DIRECTIONS,
  ORDER_TYPES,
  PLATFORMS,
  SIGNAL_STATUSES,
  TRADING_STYLES,
} from '../enums/index.js';
import { decimalString, idSchema, paginationQuerySchema } from './common.js';

export const riskSettingsSchema = z.object({
  riskPercent: decimalString({ maxDecimals: 2, positive: true }).refine(
    (v) => Number(v) >= RISK_LIMITS.minRiskPercent && Number(v) <= RISK_LIMITS.maxRiskPercent,
    `Risk per trade must be between ${String(RISK_LIMITS.minRiskPercent)}% and ${String(RISK_LIMITS.maxRiskPercent)}%`,
  ),
  dailyLossLimitPct: decimalString({ maxDecimals: 2, positive: true }).refine(
    (v) =>
      Number(v) >= RISK_LIMITS.minDailyLossPercent && Number(v) <= RISK_LIMITS.maxDailyLossPercent,
    `Daily loss limit must be between ${String(RISK_LIMITS.minDailyLossPercent)}% and ${String(RISK_LIMITS.maxDailyLossPercent)}%`,
  ),
  maxOpenTrades: z.number().int().min(1).max(RISK_LIMITS.maxOpenTrades),
  autoTradeStyles: z.array(z.enum(TRADING_STYLES)).max(3),
  maxSpreadPoints: z.number().int().positive().nullable().optional(),
});
export type RiskSettingsDto = z.output<typeof riskSettingsSchema>;

export const userSymbolsSchema = z.object({
  symbols: z
    .array(
      z.object({
        symbolId: idSchema,
        styles: z.array(z.enum(TRADING_STYLES)).min(1).max(3),
      }),
    )
    .max(50)
    .refine(
      (list) => new Set(list.map((s) => s.symbolId)).size === list.length,
      'Duplicate symbol',
    ),
});
export type UserSymbolsDto = z.output<typeof userSymbolsSchema>;

/**
 * Connect an MT4/MT5 account. The password is forwarded once to the broker
 * gateway and never stored or logged (CLAUDE.md §4.9).
 */
export const connectBrokerAccountSchema = z.object({
  platform: z.enum(PLATFORMS),
  server: z.string().trim().min(2).max(128),
  login: z
    .string()
    .trim()
    .regex(/^\d{3,20}$/, 'Account number must be digits'),
  password: z.string().min(1).max(128),
  label: z.string().trim().max(64).optional(),
});
export type ConnectBrokerAccountDto = z.output<typeof connectBrokerAccountSchema>;

/**
 * Turn auto trading on/off for one account (FR-24). Turning it on needs the
 * current two-factor code and acceptance of the auto-trading risk terms.
 */
export const autoTradingUpdateSchema = z.discriminatedUnion('enabled', [
  z.object({
    enabled: z.literal(true),
    code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app'),
    acceptRisk: z.literal(true, 'Accept the auto-trading risk terms to continue'),
  }),
  z.object({ enabled: z.literal(false) }),
]);
export type AutoTradingUpdateDto = z.output<typeof autoTradingUpdateSchema>;

export const signalListQuerySchema = paginationQuerySchema.extend({
  symbolId: idSchema.optional(),
  style: z.enum(TRADING_STYLES).optional(),
  status: z.enum(SIGNAL_STATUSES).optional(),
});
export type SignalListQuery = z.output<typeof signalListQuerySchema>;

/** Manual trade, usually pre-filled from a signal; the user may edit before sending. */
export const manualTradeSchema = z
  .object({
    brokerAccountId: idSchema,
    signalId: idSchema.optional(),
    symbolId: idSchema,
    direction: z.enum(DIRECTIONS),
    orderType: z.enum(ORDER_TYPES),
    lot: decimalString({ maxDecimals: 2, positive: true }),
    entry: decimalString({ maxDecimals: 6, positive: true }),
    stopLoss: decimalString({ maxDecimals: 6, positive: true }),
    takeProfit: decimalString({ maxDecimals: 6, positive: true }),
    /** Client-generated UUID so a double click never opens two trades. */
    idempotencyKey: z.uuid(),
  })
  .superRefine((t, ctx) => {
    const entry = Number(t.entry);
    const sl = Number(t.stopLoss);
    const tp = Number(t.takeProfit);
    const ok = t.direction === 'BUY' ? sl < entry && tp > entry : sl > entry && tp < entry;
    if (!ok) {
      ctx.addIssue({
        code: 'custom',
        path: ['stopLoss'],
        message:
          t.direction === 'BUY'
            ? 'For a buy, stop loss must be below entry and take profit above'
            : 'For a sell, stop loss must be above entry and take profit below',
      });
    }
  });
export type ManualTradeDto = z.output<typeof manualTradeSchema>;

/** Admin: stop or resume all auto trading (FR-28). */
export const killSwitchUpdateSchema = z.object({
  halted: z.boolean(),
  reason: z.string().trim().min(1).max(200).optional(),
});
export type KillSwitchUpdateDto = z.output<typeof killSwitchUpdateSchema>;

export interface KillSwitchDto {
  halted: boolean;
  reason: string | null;
  at: string | null;
  by: string | null;
}

/** Today's daily-loss state (null until the first auto-trading check of the broker day). */
export interface DailyRiskDto {
  tradingDay: string;
  startingBalance: string;
  realizedPnl: string;
  lossLimit: string;
  halted: boolean;
  haltReason: string | null;
  resumesAt: string;
}

export interface RiskOverviewDto {
  settings: RiskSettingsDto;
  today: DailyRiskDto | null;
  /** True while the platform kill switch stops all auto trading. */
  autoTradingPaused: boolean;
}
