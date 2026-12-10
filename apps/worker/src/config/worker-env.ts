import { ALL_QUEUE_NAMES, baseEnvSchema, Config } from '@app/core';
import { z } from 'zod';

export const workerEnvSchema = baseEnvSchema.extend({
  REDIS_URL: z.string().regex(/^rediss?:\/\//, 'Must be a redis:// URL'),
  /** Comma-separated queues this process consumes; empty = all. Lets us scale queues separately. */
  WORKER_QUEUES: z
    .string()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s !== ''),
    )
    .pipe(z.array(z.enum(ALL_QUEUE_NAMES as [string, ...string[]]))),
  HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1_000).default(60_000),
  /** Billing needs the database; without it the billing queue is not started. */
  DATABASE_URL: z
    .string()
    .regex(/^mysql:\/\//, 'Must be a mysql:// URL')
    .optional(),
  BILLING_SWEEP_INTERVAL_MS: z.coerce.number().int().min(10_000).default(600_000),
  API_PUBLIC_URL: z.url().default('http://localhost:4000/api/v1'),
  WEB_BASE_URL: z.url().default('http://localhost:3000'),
  NOWPAYMENTS_API_KEY: z.string().min(1).optional(),
  NOWPAYMENTS_IPN_SECRET: z.string().min(1).optional(),
  NOWPAYMENTS_SANDBOX: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  /** Market data (F-019): MetaApi token + the owner's feed account; without both the queue is off. */
  METAAPI_TOKEN: z.string().min(1).optional(),
  METAAPI_FEED_ACCOUNT_ID: z.string().min(1).optional(),
  /** Auto trading on real-money accounts (F-037); off until launch: demo accounts only. */
  ALLOW_LIVE_TRADING: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Trade manager (F-038): how often broker positions are synced and the 1:2 rule applied. */
  TRADE_SYNC_INTERVAL_MS: z.coerce.number().int().min(2_000).default(10_000),
  /** System monitor (F-043): how often checks run, and when they alert admins. */
  MONITOR_INTERVAL_MS: z.coerce.number().int().min(5_000).default(60_000),
  QUEUE_LAG_ALERT_MS: z.coerce.number().int().min(1_000).default(120_000),
  FEED_STALE_ALERT_MS: z.coerce.number().int().min(60_000).default(300_000),
  FAILED_ORDERS_ALERT: z.coerce.number().int().min(1).default(3),
  FAILED_ORDERS_WINDOW_MS: z.coerce.number().int().min(60_000).default(900_000),
  ALERT_COOLDOWN_MS: z.coerce.number().int().min(60_000).default(1_800_000),
  /** Feed broker server time minus UTC in minutes (whole hours); sets D1/W1/MN1 boundaries. */
  FEED_SERVER_OFFSET_MINUTES: z.coerce
    .number()
    .int()
    .refine((v) => v % 60 === 0 && Math.abs(v) <= 840, 'Whole hours between -840 and 840')
    .default(0),
  MARKET_POLL_INTERVAL_MS: z.coerce.number().int().min(1_000).default(5_000),
  BACKFILL_M1_DAYS: z.coerce.number().int().min(1).max(60).default(7),
  BACKFILL_H1_DAYS: z.coerce.number().int().min(1).max(3_650).default(365),
  BACKFILL_D1_DAYS: z.coerce.number().int().min(1).max(10_000).default(3_650),
  /** AI signal explanations (F-029); without a key the explanation queue is off. */
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  ANTHROPIC_MODEL: z.string().min(1).default('claude-opus-5-5'),
  ANTHROPIC_EFFORT: z.enum(['low', 'medium', 'high']).optional(),
  /** Alerts (F-031): each channel is off until its keys are set. */
  TELEGRAM_BOT_TOKEN: z.string().min(1).optional(),
  VAPID_PUBLIC_KEY: z.string().min(1).optional(),
  VAPID_PRIVATE_KEY: z.string().min(1).optional(),
  VAPID_SUBJECT: z
    .string()
    .regex(/^(mailto:|https:\/\/)/, 'mailto: or https:// URL')
    .default('mailto:admin@example.com'),
});

export type WorkerEnv = z.output<typeof workerEnvSchema>;
export type WorkerConfig = Config<WorkerEnv>;

export const loadWorkerConfig = (
  env: Record<string, string | undefined> = process.env,
): WorkerConfig => Config.load(workerEnvSchema, env);
