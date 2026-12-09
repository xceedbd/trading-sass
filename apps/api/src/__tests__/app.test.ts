import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadApiConfig } from '../config/api-env.js';
import { buildTestApp, TEST_ENV } from './test-app.js';

describe('API app', () => {
  const app = buildTestApp();

  it('returns a 404 envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(app).get('/api/v1/health/live');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
  });

  it('reuses a safe incoming request id and replaces unsafe ones', async () => {
    const ok = await request(app).get('/api/v1/health/live').set('x-request-id', 'abc12345-xyz');
    expect(ok.headers['x-request-id']).toBe('abc12345-xyz');
    const bad = await request(app).get('/api/v1/health/live').set('x-request-id', '<script>');
    expect(bad.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('allows only configured CORS origins', async () => {
    const allowed = await request(app)
      .get('/api/v1/health/live')
      .set('origin', 'https://app.example.com');
    expect(allowed.headers['access-control-allow-origin']).toBe('https://app.example.com');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    const denied = await request(app)
      .get('/api/v1/health/live')
      .set('origin', 'https://evil.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app)
      .post('/api/v1/health')
      .set('content-type', 'application/json')
      .send('{oops');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('rate limits with the standard 429 envelope', async () => {
    const limited = buildTestApp({ env: { RATE_LIMIT_MAX: '2' } });
    await request(limited).get('/api/v1/health/live').expect(200);
    await request(limited).get('/api/v1/health/live').expect(200);
    const res = await request(limited).get('/api/v1/health/live');
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.headers['ratelimit-policy']).toBeDefined();
  });

  it('serves an OpenAPI 3.1 document', async () => {
    const res = await request(app).get('/api/v1/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(res.body.info.version).toBe('1.2.3');
    expect(Object.keys(res.body.paths as Record<string, unknown>)).toEqual(
      expect.arrayContaining(['/health', '/health/live']),
    );
  });
});

describe('API config', () => {
  it('parses CORS origins and defaults', () => {
    const config = loadApiConfig(TEST_ENV);
    expect(config.get('CORS_ORIGINS')).toEqual([
      'http://localhost:3000',
      'https://app.example.com',
    ]);
    expect(config.get('API_PORT')).toBe(4000);
  });

  it('fails fast on a bad database URL', () => {
    expect(() => loadApiConfig({ ...TEST_ENV, DATABASE_URL: 'postgres://x' })).toThrow(
      /DATABASE_URL/,
    );
  });
});
