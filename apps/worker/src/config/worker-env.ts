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
});

export type WorkerEnv = z.output<typeof workerEnvSchema>;
export type WorkerConfig = Config<WorkerEnv>;

export const loadWorkerConfig = (
  env: Record<string, string | undefined> = process.env,
): WorkerConfig => Config.load(workerEnvSchema, env);
