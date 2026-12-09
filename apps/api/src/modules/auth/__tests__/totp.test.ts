import { describe, expect, it } from 'vitest';
import { Totp } from '../services/totp.js';

// RFC 6238 appendix B, SHA1 secret "12345678901234567890" (last 6 of the 8-digit values).
const RFC_SECRET = Totp.base32Encode(Buffer.from('12345678901234567890'));

describe('Totp', () => {
  it.each([
    [59, '287082'],
    [1_111_111_109, '081804'],
    [1_234_567_890, '005924'],
    [2_000_000_000, '279037'],
  ] as const)('matches the RFC 6238 vector at t=%i', (seconds, code) => {
    expect(Totp.codeAt(RFC_SECRET, Totp.stepAt(new Date(seconds * 1000)))).toBe(code);
  });

  it('base32 round-trips', () => {
    const secret = Totp.generateSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(Totp.base32Encode(Totp.base32Decode(secret))).toBe(secret);
    expect(() => Totp.base32Decode('not base32!')).toThrow(/base32/);
  });

  it('accepts codes one step either side and returns the step', () => {
    const now = new Date('2026-12-09T12:00:10Z');
    const step = Totp.stepAt(now);
    const secret = Totp.generateSecret();
    expect(Totp.verify(secret, Totp.codeAt(secret, step), now)).toBe(step);
    expect(Totp.verify(secret, Totp.codeAt(secret, step - 1), now)).toBe(step - 1);
    expect(Totp.verify(secret, Totp.codeAt(secret, step + 1), now)).toBe(step + 1);
    expect(Totp.verify(secret, Totp.codeAt(secret, step - 3), now)).toBeNull();
    expect(Totp.verify(secret, 'abcdef', now)).toBeNull();
  });

  it('refuses a step already used (no replay)', () => {
    const now = new Date('2026-12-09T12:00:10Z');
    const step = Totp.stepAt(now);
    const secret = Totp.generateSecret();
    expect(Totp.verify(secret, Totp.codeAt(secret, step), now, step)).toBeNull();
    expect(Totp.verify(secret, Totp.codeAt(secret, step + 1), now, step)).toBe(step + 1);
  });

  it('builds an otpauth URL for authenticator apps', () => {
    const url = Totp.otpauthUrl('ABC', 'me@example.com', 'Trading SaaS');
    expect(url).toBe(
      'otpauth://totp/Trading%20SaaS%3Ame%40example.com?secret=ABC&issuer=Trading+SaaS&algorithm=SHA1&digits=6&period=30',
    );
  });
});
