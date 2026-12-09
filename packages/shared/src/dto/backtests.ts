import { z } from 'zod';
import { TRADING_STYLES } from '../enums/index.js';
import { idSchema, paginationQuerySchema } from './common.js';

const DAY_MS = 86_400_000;
/** Longest window one run may cover (keeps a run within worker memory/time). */
export const BACKTEST_MAX_DAYS = 366;

/** Admin: start a backtest run (F-027b). Dates are ISO strings, evaluated in UTC. */
export const backtestCreateSchema = z
  .object({
    style: z.enum(TRADING_STYLES),
    /** Defaults to the style's active engine config. */
    engineConfigId: idSchema.optional(),
    symbolIds: z.array(idSchema).min(1).max(20),
    from: z.iso.datetime({ offset: true }).transform((s) => new Date(s)),
    to: z.iso.datetime({ offset: true }).transform((s) => new Date(s)),
    /** Costs per trade in points. */
    spreadPoints: z.number().int().min(0).max(100_000).default(0),
    commissionPoints: z.number().int().min(0).max(100_000).default(0),
    /** Bars per timeframe the engine sees at each step. */
    lookbackBars: z.number().int().min(50).max(2_000).default(300),
  })
  .refine((v) => v.to.getTime() > v.from.getTime(), {
    error: '`to` must be after `from`',
    path: ['to'],
  })
  .refine((v) => v.to.getTime() - v.from.getTime() <= BACKTEST_MAX_DAYS * DAY_MS, {
    error: `A run can cover at most ${String(BACKTEST_MAX_DAYS)} days`,
    path: ['to'],
  });

export type BacktestCreateDto = z.output<typeof backtestCreateSchema>;

export const backtestListQuerySchema = paginationQuerySchema.extend({
  style: z.enum(TRADING_STYLES).optional(),
});
export type BacktestListQuery = z.output<typeof backtestListQuerySchema>;

export const BACKTEST_STATUSES = ['QUEUED', 'RUNNING', 'DONE', 'FAILED'] as const;
export type BacktestStatus = (typeof BACKTEST_STATUSES)[number];
