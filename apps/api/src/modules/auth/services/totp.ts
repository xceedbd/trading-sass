import { createHmac, randomBytes } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const DIGITS = 6;

/**
 * Time-based one-time passwords (RFC 6238: HMAC-SHA1, 30 s, 6 digits), the
 * format authenticator apps (Google Authenticator, Authy, 1Password) use.
 * Pure: the caller passes the time.
 */
export class Totp {
  /** 160-bit random secret, base32 (what the user scans or types). */
  static generateSecret(): string {
    return Totp.base32Encode(randomBytes(20));
  }

  static stepAt(time: Date): number {
    return Math.floor(time.getTime() / 1000 / STEP_SECONDS);
  }

  static codeAt(secret: string, step: number): string {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const hmac = createHmac('sha1', Totp.base32Decode(secret)).update(counter).digest();
    const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
    const binary = hmac.readUInt32BE(offset) & 0x7fffffff;
    return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
  }

  /**
   * Returns the time-step the code belongs to (now ±`window` steps, for clock
   * drift), or null. Steps at or before `lastStep` are refused so a code
   * can't be replayed.
   */
  static verify(
    secret: string,
    code: string,
    now: Date,
    lastStep: number | null = null,
    window = 1,
  ): number | null {
    if (!/^\d{6}$/.test(code)) return null;
    const current = Totp.stepAt(now);
    for (let step = current - window; step <= current + window; step++) {
      if (lastStep !== null && step <= lastStep) continue;
      if (Totp.codeAt(secret, step) === code) return step;
    }
    return null;
  }

  static otpauthUrl(secret: string, account: string, issuer: string): string {
    const label = encodeURIComponent(`${issuer}:${account}`);
    const params = new URLSearchParams({
      secret,
      issuer,
      algorithm: 'SHA1',
      digits: '6',
      period: '30',
    });
    return `otpauth://totp/${label}?${params.toString()}`;
  }

  static base32Encode(data: Buffer): string {
    let bits = 0;
    let value = 0;
    let out = '';
    for (const byte of data) {
      value = (value << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        out += ALPHABET.charAt((value >>> (bits - 5)) & 31);
        bits -= 5;
      }
    }
    if (bits > 0) out += ALPHABET.charAt((value << (5 - bits)) & 31);
    return out;
  }

  static base32Decode(input: string): Buffer {
    const clean = input.replace(/[\s=]/g, '').toUpperCase();
    let bits = 0;
    let value = 0;
    const bytes: number[] = [];
    for (const char of clean) {
      const index = ALPHABET.indexOf(char);
      if (index < 0) throw new Error('Invalid base32 secret');
      value = (value << 5) | index;
      bits += 5;
      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    return Buffer.from(bytes);
  }
}
