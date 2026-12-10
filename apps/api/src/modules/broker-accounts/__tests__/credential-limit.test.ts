import 'reflect-metadata';
import { FixedClock } from '@app/core';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadApiConfig } from '../../../config/api-env.js';
import { buildTestApp, TEST_ENV } from '../../../__tests__/test-app.js';
import { AccessTokenService } from '../../auth/services/access-token.service.js';

const ENV = { AUTH_RATE_LIMIT_MAX: '2' };
const ACCOUNT = '/api/v1/broker-accounts/ckzzzzzzzzzzzzzzzzzzzzzzz/auto-trading';

async function bearer(): Promise<string> {
  const tokens = new AccessTokenService(
    loadApiConfig({ ...TEST_ENV, ...ENV }),
    new FixedClock('2026-12-09T12:00:00Z'),
  );
  const token = await tokens.sign({ userId: 'user_1', role: 'CUSTOMER', sessionId: 'sess_1' });
  return `Bearer ${token}`;
}

/** F-044: password and 2FA-code routes share the strict credential limit. */
describe('credential rate limit on broker routes', () => {
  it('limits turning on auto trading (2FA code guesses)', async () => {
    const app = buildTestApp({ env: ENV });
    const auth = await bearer();
    for (let i = 0; i < 2; i += 1) {
      const res = await request(app).put(ACCOUNT).set('Authorization', auth).send({});
      expect(res.status).toBe(400);
    }
    const res = await request(app).put(ACCOUNT).set('Authorization', auth).send({});
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ success: false, error: { code: 'RATE_LIMITED' } });
  });

  it('shares one counter with login and broker connect', async () => {
    const app = buildTestApp({ env: ENV });
    const auth = await bearer();
    expect((await request(app).post('/api/v1/auth/login').send({})).status).toBe(400);
    expect(
      (await request(app).post('/api/v1/broker-accounts').set('Authorization', auth).send({}))
        .status,
    ).toBe(400);
    const res = await request(app).put(ACCOUNT).set('Authorization', auth).send({});
    expect(res.status).toBe(429);
  });
});
