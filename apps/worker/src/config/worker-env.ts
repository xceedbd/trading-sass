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
});

export type WorkerEnv = z.output<typeof workerEnvSchema>;
export type WorkerConfig = Config<WorkerEnv>;

export const loadWorkerConfig = (
  env: Record<string, string | undefined> = process.env,
): WorkerConfig => Config.load(workerEnvSchema, env);
