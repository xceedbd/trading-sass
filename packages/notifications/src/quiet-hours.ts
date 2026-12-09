import { z } from 'zod';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24h)');

/** `{ from: "22:00", to: "06:00", timezone: "Asia/Dhaka" }`; from > to wraps midnight. */
export const quietHoursSchema = z.object({
  from: hhmm,
  to: hhmm,
  timezone: z.string().refine(
    (tz) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    },
    { error: 'Unknown time zone' },
  ),
});
export type QuietHoursWindow = z.output<typeof quietHoursSchema>;

/** Quiet-hours check in the user's own time zone (FR-31). Pure: `now` is passed in. */
export class QuietHours {
  static parse(value: unknown): QuietHoursWindow | null {
    const parsed = quietHoursSchema.safeParse(value);
    return parsed.success ? parsed.data : null;
  }

  /** Minutes since local midnight in `timezone`. */
  static localMinutes(now: Date, timezone: string): number {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
    return get('hour') * 60 + get('minute');
  }

  static isQuiet(now: Date, window: QuietHoursWindow | null): boolean {
    if (window === null) return false;
    const toMin = (s: string): number => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
    const from = toMin(window.from);
    const to = toMin(window.to);
    if (from === to) return false;
    const t = QuietHours.localMinutes(now, window.timezone);
    return from < to ? t >= from && t < to : t >= from || t < to;
  }
}
