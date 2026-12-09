/** API-specific DI tokens (shared ones are in @app/core TOKENS). */
export const API_TOKENS = {
  Prisma: Symbol.for('api.Prisma'),
  Redis: Symbol.for('api.Redis'),
  HealthChecks: Symbol.for('api.HealthChecks'),
} as const;
