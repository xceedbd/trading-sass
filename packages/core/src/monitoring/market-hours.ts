/**
 * Forex/metals trading week in UTC, used to tell a quiet weekend from a dead
 * feed. Conservative: closed from Friday 20:00 to Sunday 22:00 UTC, which
 * covers both daylight-saving offsets of the New York close.
 */
export class MarketHours {
  static isOpen(at: Date): boolean {
    const day = at.getUTCDay();
    const hour = at.getUTCHours();
    if (day === 6) return false;
    if (day === 5 && hour >= 20) return false;
    if (day === 0 && hour < 22) return false;
    return true;
  }
}
