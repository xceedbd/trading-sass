/** API-specific DI tokens (shared ones are in @app/core TOKENS). */
export const API_TOKENS = {
  Prisma: Symbol.for('api.Prisma'),
  Redis: Symbol.for('api.Redis'),
  HealthChecks: Symbol.for('api.HealthChecks'),
  /** `{ channel: TelegramChannel | null }` (boxed: tsyringe can't hold null). */
  Telegram: Symbol.for('api.Telegram'),
} as const;
