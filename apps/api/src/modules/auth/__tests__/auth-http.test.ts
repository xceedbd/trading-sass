import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';

/** HTTP behaviour that needs no database. */
describe('auth routes without a session', () => {
  const app = buildTestApp();

  it('GET /auth/me needs a bearer token', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('GET /auth/me rejects a bad token', async () => {
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer abc.def.ghi');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });

  it('POST /auth/register validates the body', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'not-an-email', password: 'short', country: 'XX1' });
    expect(res.status).toBe(400);
    const paths = (res.body.error.details.issues as { path: string }[]).map((i) => i.path);
    expect(paths).toEqual(
      expect.arrayContaining(['email', 'password', 'acceptTerms', 'acceptRiskDisclosure']),
    );
  });

  it('POST /auth/refresh without a cookie is 401', async () => {
    const res = await request(app).post('/api/v1/auth/refresh');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });

  it('POST /auth/refresh with a malformed cookie is 401 and clears it', async () => {
    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', 'refresh_token=garbage');
    expect(res.status).toBe(401);
    expect(String(res.headers['set-cookie'])).toMatch(/refresh_token=;/);
  });

  it('POST /auth/logout without a cookie still succeeds', async () => {
    const res = await request(app).post('/api/v1/auth/logout');
    expect(res.status).toBe(204);
  });

  it('limits credential endpoints per IP', async () => {
    const limited = buildTestApp({ env: { AUTH_RATE_LIMIT_MAX: '2' } });
    const hit = () => request(limited).post('/api/v1/auth/login').send({});
    expect((await hit()).status).toBe(400);
    expect((await hit()).status).toBe(400);
    const third = await hit();
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('RATE_LIMITED');
  });

  it('documents the auth routes in OpenAPI', async () => {
    const res = await request(app).get('/api/v1/openapi.json');
    expect(Object.keys(res.body.paths as Record<string, unknown>)).toEqual(
      expect.arrayContaining(['/auth/register', '/auth/login', '/auth/refresh', '/auth/me']),
    );
    expect(res.body.components.securitySchemes.bearerAuth.scheme).toBe('bearer');
  });
});
