import { baseEnvSchema, Config, Duration } from '@app/core';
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
  /** Public URL of this API incl. /api/v1 (payment provider callbacks). */
  API_PUBLIC_URL: z.url().default('http://localhost:4000/api/v1'),
  /** Where the web app runs; used for links in emails. */
  WEB_BASE_URL: z.url().default('http://localhost:3000'),

  // --- Auth ---
  /** HMAC key for access-token JWTs (HS256). Generate: `openssl rand -hex 32`. */
  JWT_ACCESS_SECRET: z.string().min(32, 'Use at least 32 characters'),
  JWT_ACCESS_TTL: Duration.schema('15m'),
  /** HMAC key for hashing refresh and one-time tokens before they are stored. */
  AUTH_TOKEN_SECRET: z.string().min(32, 'Use at least 32 characters'),
  REFRESH_TOKEN_TTL: Duration.schema('30d'),
  /** 32-byte key (64 hex chars) for secrets at rest, e.g. TOTP seeds. `openssl rand -hex 32`. */
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'Use 64 hex characters'),
  /** Name shown in authenticator apps. */
  TOTP_ISSUER: z.string().min(1).max(40).default('Trading SaaS'),
  /** Bearer token for GET /monitoring/metrics (Prometheus). Unset: the endpoint is off (404). */
  METRICS_TOKEN: z.string().min(16).optional(),
  /** `Secure` flag on the refresh cookie; defaults to on in production. */
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  // --- Payments (NOWPayments). Billing returns 503 until both are set. ---
  NOWPAYMENTS_API_KEY: z.string().min(1).optional(),
  NOWPAYMENTS_IPN_SECRET: z.string().min(1).optional(),
  NOWPAYMENTS_SANDBOX: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  // --- Alerts (F-031). Telegram linking needs all three; push needs the public key. ---
  /** MetaApi.cloud token for customers' broker accounts (F-034); connecting is off without it. */
  METAAPI_TOKEN: z.string().min(1).optional(),
  /**
   * Orders on real-money (non-demo) accounts. Off until launch: during
   * development only demo accounts may trade (CLAUDE.md §7).
   */
  ALLOW_LIVE_TRADING: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  TELEGRAM_BOT_TOKEN: z.string().min(1).optional(),
  /** Bot username without @, for t.me deep links. */
  TELEGRAM_BOT_USERNAME: z
    .string()
    .regex(/^[A-Za-z0-9_]{5,32}$/, 'Bot username without @')
    .optional(),
  /** Sent by Telegram in X-Telegram-Bot-Api-Secret-Token (set with setWebhook). */
  TELEGRAM_WEBHOOK_SECRET: z
    .string()
    .regex(/^[A-Za-z0-9_-]{16,256}$/, '16-256 chars: letters, digits, _ and -')
    .optional(),
  VAPID_PUBLIC_KEY: z.string().min(1).optional(),
  /** Broker server time minus UTC in minutes (whole hours); the daily loss limit resets at its midnight. */
  FEED_SERVER_OFFSET_MINUTES: z.coerce
    .number()
    .int()
    .refine((v) => v % 60 === 0 && Math.abs(v) <= 840, 'Whole hours between -840 and 840')
    .default(0),
  /** Stricter limit for login/register/password endpoints, per IP. */
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
});

export type ApiEnv = z.output<typeof apiEnvSchema>;
export type ApiConfig = Config<ApiEnv>;

export const loadApiConfig = (env: Record<string, string | undefined> = process.env): ApiConfig =>
  Config.load(apiEnvSchema, env);
