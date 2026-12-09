import { inject, injectable, TOKENS } from '@app/core';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { ApiConfig } from '../../../config/api-env.js';

/**
 * Random tokens for refresh sessions and one-time links. Only an HMAC of a
 * token is stored, so a database leak doesn't reveal usable tokens.
 */
@injectable()
export class SecureTokens {
  private readonly secret: string;

  constructor(@inject(TOKENS.Config) config: ApiConfig) {
    this.secret = config.get('AUTH_TOKEN_SECRET');
  }

  /** 256-bit random token, base64url (43 chars). */
  generate(): string {
    return randomBytes(32).toString('base64url');
  }

  hash(token: string): string {
    return createHmac('sha256', this.secret).update(token).digest('hex');
  }

  /** Constant-time check of `token` against a stored hash. */
  matches(token: string, storedHash: string): boolean {
    const a = Buffer.from(this.hash(token), 'hex');
    const b = Buffer.from(storedHash, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
