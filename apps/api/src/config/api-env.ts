import { baseEnvSchema, Config } from '@app/core';
import { z } from 'zod';

const csv = z
  .string()
  .default('')
  .transform((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s !== ''),
  );

export const apiEnvSchema = baseEnvSchema.extend({
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  CORS_ORIGINS: csv,
  DATABASE_URL: z.string().regex(/^mysql:\/\//, 'Must be a mysql:// URL'),
  REDIS_URL: z.string().regex(/^rediss?:\/\//, 'Must be a redis:// URL'),
  /** Number of reverse proxies in front of the API (for correct client IPs). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  APP_VERSION: z.string().default('0.0.0'),
});

export type ApiEnv = z.output<typeof apiEnvSchema>;
export type ApiConfig = Config<ApiEnv>;

export const loadApiConfig = (env: Record<string, string | undefined> = process.env): ApiConfig =>
  Config.load(apiEnvSchema, env);
