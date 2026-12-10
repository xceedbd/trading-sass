import { DatabaseClient, type PrismaClient } from '@app/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MonitoringRepository } from '../jobs/monitoring/monitoring.repository.js';

const dbUrl = process.env['TEST_DATABASE_URL'];

describe.runIf(Boolean(dbUrl))('MonitoringRepository with MySQL', () => {
  let prisma: PrismaClient;
  let repo: MonitoringRepository;

  beforeAll(() => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    repo = new MonitoringRepository(prisma);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('reads the newest M1 candle of every active symbol', async () => {
    const active = await prisma.symbol.count({ where: { isActive: true } });
    const latest = await repo.latestM1();
    expect(latest).toHaveLength(active);
    for (const l of latest) {
      expect(typeof l.symbol).toBe('string');
      expect(l.time === null || l.time instanceof Date).toBe(true);
    }
  });

  it('counts failed orders and lists active admins', async () => {
    expect(await repo.failedOrders(new Date('2100-01-01T00:00:00Z'))).toBe(0);
    const admins = await repo.adminIds();
    expect(Array.isArray(admins)).toBe(true);
  });
});
