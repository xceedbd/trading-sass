import 'reflect-metadata';
import { LoggerFactory } from '@app/core';
import { DatabaseClient, type PrismaClient } from '@app/database';
import { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppFactory } from '../app.js';
import { ApiContainer } from '../bootstrap/api-container.js';
import { loadApiConfig } from '../config/api-env.js';
import { createModules } from '../modules/index.js';
import { TEST_ENV } from './test-app.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const redisUrl = process.env['TEST_REDIS_URL'];

describe.runIf(Boolean(dbUrl) && Boolean(redisUrl))('API with real MySQL + Redis', () => {
  let prisma: PrismaClient;
  let redis: Redis;

  beforeAll(() => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    redis = new Redis(redisUrl ?? '');
  });
  afterAll(async () => {
    await prisma.$disconnect();
    await redis.quit();
  });

  it('reports database and redis up, rate limit stored in Redis', async () => {
    const config = loadApiConfig({
      ...TEST_ENV,
      DATABASE_URL: dbUrl ?? '',
      REDIS_URL: redisUrl ?? '',
    });
    const container = ApiContainer.create({
      config,
      prisma,
      redis,
      logger: LoggerFactory.silent(),
    });
    const app = AppFactory.create(container, createModules());
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.data.checks).toEqual({ database: 'up', redis: 'up' });
    expect((await redis.keys('rl:api:*')).length).toBeGreaterThan(0);
  });
});
