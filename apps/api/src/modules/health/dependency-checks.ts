import type { PrismaClient } from '@app/database';
import type { Redis } from 'ioredis';
import type { IHealthCheck } from './health-check.js';

export class DatabaseHealthCheck implements IHealthCheck {
  readonly name = 'database';
  constructor(private readonly prisma: PrismaClient) {}
  async check(): Promise<void> {
    await this.prisma.$queryRaw`SELECT 1`;
  }
}

export class RedisHealthCheck implements IHealthCheck {
  readonly name = 'redis';
  constructor(private readonly redis: Redis) {}
  async check(): Promise<void> {
    await this.redis.ping();
  }
}
