import { z } from 'zod';

const UNIT_MS = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;
const PATTERN = /^(\d+)([smhd])$/;

/** Parses short durations such as `90s`, `15m`, `12h`, `30d` (used in env config). */
export class Duration {
  static toMs(value: string): number {
    const match = PATTERN.exec(value.trim());
    if (match === null) throw new Error(`Invalid duration "${value}" (use e.g. 15m, 30d)`);
    const [, amount, unit] = match as unknown as [string, string, keyof typeof UNIT_MS];
    return Number(amount) * UNIT_MS[unit];
  }

  /** Zod schema: a duration string in, milliseconds out. */
  static schema(defaultValue: string): z.ZodType<number, string | undefined> {
    return z
      .string()
      .default(defaultValue)
      .refine((v) => PATTERN.test(v.trim()), 'Use a duration like 15m, 12h or 30d')
      .transform((v) => Duration.toMs(v));
  }
}
