/** API-specific DI tokens (shared ones are in @app/core TOKENS). */
export const API_TOKENS = {
  Prisma: Symbol.for('api.Prisma'),
  Redis: Symbol.for('api.Redis'),
  HealthChecks: Symbol.for('api.HealthChecks'),
  /** `{ channel: TelegramChannel | null }` (boxed: tsyringe can't hold null). */
  Telegram: Symbol.for('api.Telegram'),
  /** `BrokerBox`: `{ gateway: IBrokerGateway | null, wait }` (F-034). */
  Broker: Symbol.for('api.Broker'),
  /** `{ store: MonitorStore | null }`: worker heartbeat + monitor report in Redis (F-043). */
  Monitor: Symbol.for('api.Monitor'),
} as const;
