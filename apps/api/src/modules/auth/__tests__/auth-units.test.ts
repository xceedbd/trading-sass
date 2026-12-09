import 'reflect-metadata';
import { FixedClock } from '@app/core';
import { describe, expect, it } from 'vitest';
import { loadApiConfig } from '../../../config/api-env.js';
import { TEST_ENV } from '../../../__tests__/test-app.js';
import { AccessTokenService } from '../services/access-token.service.js';
import { PasswordHasher } from '../services/password-hasher.js';
import { SecureTokens } from '../services/secure-tokens.js';

const config = (env: Record<string, string> = {}) => loadApiConfig({ ...TEST_ENV, ...env });

describe('AccessTokenService', () => {
  const ctx = { userId: 'user_1', role: 'CUSTOMER' as const, sessionId: 'sess_1' };

  it('signs and verifies a token with user, role and session', async () => {
    const service = new AccessTokenService(config(), new FixedClock('2026-12-09T12:00:00Z'));
    expect(service.ttlSeconds).toBe(900);
    await expect(service.verify(await service.sign(ctx))).resolves.toEqual(ctx);
  });

  it('rejects an expired token', async () => {
    const clock = new FixedClock('2026-12-09T12:00:00Z');
    const service = new AccessTokenService(config(), clock);
    const token = await service.sign(ctx);
    clock.advance(16 * 60_000);
    await expect(service.verify(token)).rejects.toMatchObject({
      statusCode: 401,
      message: 'Access token expired',
    });
  });

  it('rejects a token signed with another secret or tampered with', async () => {
    const clock = new FixedClock('2026-12-09T12:00:00Z');
    const other = new AccessTokenService(
      config({ JWT_ACCESS_SECRET: 'another-secret-another-secret-another-secret' }),
      clock,
    );
    const service = new AccessTokenService(config(), clock);
    await expect(service.verify(await other.sign(ctx))).rejects.toMatchObject({ statusCode: 401 });
    const token = await service.sign(ctx);
    await expect(service.verify(`${token}x`)).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
  });

  it('requires secrets of at least 32 characters', () => {
    expect(() => config({ JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
  });
});

describe('SecureTokens', () => {
  const tokens = new SecureTokens(config());

  it('generates distinct 256-bit url-safe tokens', () => {
    const a = tokens.generate();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(tokens.generate()).not.toBe(a);
  });

  it('stores an HMAC, not the token, and matches in constant time', () => {
    const token = tokens.generate();
    const hash = tokens.hash(token);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain(token);
    expect(tokens.matches(token, hash)).toBe(true);
    expect(tokens.matches(tokens.generate(), hash)).toBe(false);
    expect(tokens.matches(token, 'not-hex')).toBe(false);
  });

  it('depends on the secret', () => {
    const other = new SecureTokens(
      config({ AUTH_TOKEN_SECRET: 'another-secret-another-secret-another-secret' }),
    );
    expect(other.hash('abc')).not.toBe(tokens.hash('abc'));
  });
});

describe('PasswordHasher', () => {
  const hasher = new PasswordHasher();

  it('hashes with argon2id and verifies', async () => {
    const hash = await hasher.hash('Correct-horse-1');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    await expect(hasher.verify(hash, 'Correct-horse-1')).resolves.toBe(true);
    await expect(hasher.verify(hash, 'wrong-password-1')).resolves.toBe(false);
  });

  it('returns false for a malformed hash and for the dummy check', async () => {
    await expect(hasher.verify('not-a-hash', 'x')).resolves.toBe(false);
    await expect(hasher.verifyDummy('anything')).resolves.toBe(false);
  });
});
