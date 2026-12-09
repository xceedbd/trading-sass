/**
 * The broker server's trading day, as a UTC date at midnight (for
 * `DailyRiskState.tradingDay`). `offsetMinutes` = server time − UTC, e.g.
 * 120 for a GMT+2 server (ARCHITECTURE §8: trading day = broker server day).
 */
export class TradingDay {
  static of(now: Date, offsetMinutes: number): Date {
    const server = new Date(now.getTime() + offsetMinutes * 60_000);
    return new Date(Date.UTC(server.getUTCFullYear(), server.getUTCMonth(), server.getUTCDate()));
  }

  /** When the next trading day starts, in UTC. */
  static nextStart(now: Date, offsetMinutes: number): Date {
    const day = TradingDay.of(now, offsetMinutes);
    return new Date(day.getTime() + 24 * 3_600_000 - offsetMinutes * 60_000);
  }
}
