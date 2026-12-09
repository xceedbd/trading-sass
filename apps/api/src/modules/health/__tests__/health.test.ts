import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { FixedClock } from '@app/core';
import { buildTestApp, FakeCheck } from '../../../__tests__/test-app.js';

describe('GET /api/v1/health', () => {
  it('is 200 when every dependency is up', async () => {
    const clock = new FixedClock('2026-12-09T12:00:00Z');
    const app = buildTestApp({ clock });
    clock.advance(90_000);
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        status: 'ok',
        version: '1.2.3',
        time: '2026-12-09T12:01:30.000Z',
        uptimeSeconds: 90,
        checks: { database: 'up', redis: 'up' },
      },
    });
  });

  it('is 503 and degraded when a dependency is down', async () => {
    const app = buildTestApp({
      checks: [new FakeCheck('database'), new FakeCheck('redis', false)],
    });
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(503);
    expect(res.body.data.status).toBe('degraded');
    expect(res.body.data.checks).toEqual({ database: 'up', redis: 'down' });
  });

  it('liveness does not depend on dependencies', async () => {
    const app = buildTestApp({ checks: [new FakeCheck('database', false)] });
    const res = await request(app).get('/api/v1/health/live');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { status: 'ok' } });
  });
});
