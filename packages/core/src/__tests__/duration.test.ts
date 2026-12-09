import { describe, expect, it } from 'vitest';
import { Duration } from '../index.js';

describe('Duration', () => {
  it.each([
    ['90s', 90_000],
    ['15m', 900_000],
    ['12h', 43_200_000],
    ['30d', 2_592_000_000],
  ] as const)('parses %s', (input, ms) => {
    expect(Duration.toMs(input)).toBe(ms);
  });

  it('rejects bad input', () => {
    expect(() => Duration.toMs('15 minutes')).toThrow(/Invalid duration/);
  });

  it('works as a zod schema with a default', () => {
    expect(Duration.schema('15m').parse(undefined)).toBe(900_000);
    expect(Duration.schema('15m').parse('1h')).toBe(3_600_000);
    expect(Duration.schema('15m').safeParse('soon').success).toBe(false);
  });
});
