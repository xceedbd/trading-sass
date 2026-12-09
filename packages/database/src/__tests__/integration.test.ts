import { verify } from 'argon2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BaseRepository, LoggerFactory, BaseService } from '@app/core';
import {
  DatabaseClient,
  DatabaseSeeder,
  PrismaTransactionRunner,
  type Plan,
  type Prisma,
  type PrismaClient,
  type TransactionClient,
} from '../index.js';

const url = process.env['TEST_DATABASE_URL'];

/** Proves real Prisma delegates satisfy BaseRepository's CrudDelegate (compile-time + runtime). */
class PlanRepository extends BaseRepository<
  Plan,
  Prisma.PlanWhereInput,
  Prisma.PlanCreateInput,
  Prisma.PlanUpdateInput,
  Prisma.PlanOrderByWithRelationInput
> {
  protected readonly entityName = 'Plan';
  constructor(prisma: PrismaClient) {
    super(prisma.plan);
  }
}

class CounterService extends BaseService<TransactionClient> {
  constructor(runner: PrismaTransactionRunner) {
    super(LoggerFactory.silent(), runner);
  }
  /** Creates a setting then fails, to prove rollback. */
  failAfterWrite(): Promise<void> {
    return this.withTransaction(async (tx) => {
      await tx.appSetting.create({ data: { key: 'ROLLBACK_PROBE', value: true } });
      throw new Error('abort');
    });
  }
}

describe.runIf(url !== undefined && url !== '')('database integration (TEST_DATABASE_URL)', () => {
  let prisma: PrismaClient;
  beforeAll(() => {
    prisma = DatabaseClient.create({ url: url ?? '' });
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('seeds idempotently and hashes the admin password with argon2id', async () => {
    const seeder = new DatabaseSeeder(prisma);
    const email = `admin+${String(Date.now())}@test.dev`;
    const first = await seeder.run({ adminEmail: email.toUpperCase(), adminPassword: '' });
    const second = await seeder.run({ adminEmail: email, adminPassword: '' });

    expect(first.generatedAdminPassword).toBeDefined();
    expect(second.generatedAdminPassword).toBeUndefined();
    expect(await prisma.plan.count()).toBe(3);
    expect(await prisma.symbol.count()).toBe(15);
    expect(await prisma.engineConfig.count({ where: { isActive: true } })).toBe(3);

    const admin = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(admin.role).toBe('ADMIN');
    expect(admin.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(await verify(admin.passwordHash, first.generatedAdminPassword!)).toBe(true);
  });

  it('keeps decimals exact', async () => {
    const pro = await prisma.plan.findUniqueOrThrow({ where: { code: 'PRO' } });
    expect(pro.priceUsd.toFixed(2)).toBe('99.00');
    const gold = await prisma.symbol.findUniqueOrThrow({ where: { name: 'XAUUSD' } });
    expect(gold.pipSize.toString()).toBe('0.1');
  });

  it('works through BaseRepository', async () => {
    const repo = new PlanRepository(prisma);
    const page = await repo.paginate({ pageSize: 2 }, { isActive: true }, { sortOrder: 'asc' });
    expect(page.items.map((p) => p.code)).toEqual(['STARTER', 'PRO']);
    expect(page.meta.total).toBe(3);
    const starter = await repo.findOne({ code: 'STARTER' });
    expect((await repo.findByIdOrThrow(starter!.id)).maxSymbols).toBe(5);
  });

  it('rolls back failed transactions', async () => {
    const service = new CounterService(new PrismaTransactionRunner(prisma));
    await expect(service.failAfterWrite()).rejects.toThrow('abort');
    expect(await prisma.appSetting.findUnique({ where: { key: 'ROLLBACK_PROBE' } })).toBeNull();
  });
});
