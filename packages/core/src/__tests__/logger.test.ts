import { describe, expect, it } from 'vitest';
import { LoggerFactory } from '../logger/index.js';
import { captureLogger } from './helpers.js';

describe('LoggerFactory', () => {
  it('redacts secrets at any common depth', () => {
    const { logger, lines } = captureLogger();
    logger.info(
      {
        password: 'p1',
        token: 't1',
        user: { email: 'a@b.c', passwordHash: 'h1', twoFactorSecret: 's1' },
        broker: { credentials: { password: 'mt5-master', investorPassword: 'readonly-pw-42' } },
        req: { headers: { authorization: 'Bearer abc', cookie: 'sid=1' } },
      },
      'hello',
    );
    const raw = JSON.stringify(lines());
    for (const secret of [
      'p1',
      't1',
      'h1',
      's1',
      'mt5-master',
      'readonly-pw-42',
      'Bearer abc',
      'sid=1',
    ]) {
      expect(raw).not.toContain(secret);
    }
    expect(raw).toContain(LoggerFactory.REDACTED);
    expect(raw).toContain('a@b.c');
  });

  it('writes ISO timestamps and respects level', () => {
    const { logger, lines } = captureLogger('warn');
    logger.info('hidden');
    logger.warn('shown');
    const out = lines();
    expect(out).toHaveLength(1);
    expect(out[0]?.['msg']).toBe('shown');
    expect(String(out[0]?.['time'])).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
  });

  it('silent logger writes nothing', () => {
    expect(LoggerFactory.silent().level).toBe('silent');
  });
});
