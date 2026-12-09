import { PaymentRequiredError } from '@app/core';
import { DatabaseClient, Prisma, type PrismaClient } from '@app/database';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EntitlementService, SymbolSelectionError, UserSymbolRepository } from '../index.js';

const dbUrl = process.env['TEST_DATABASE_URL'];

describe.runIf(Boolean(dbUrl))('EntitlementService with MySQL', () => {
  let prisma: PrismaClient;
  let service: EntitlementService;
  const planIds: string[] = [];
  const symbolIds: string[] = [];
  const userIds: string[] = [];

  const plan = async (maxSymbols: number, allowedStyles: string[]) => {
    const p = await prisma.plan.create({
      data: {
        code: `EN_${randomUUID().slice(0, 8).toUpperCase()}`,
        name: 'Entitlement test',
        priceUsd: new Prisma.Decimal('49.00'),
        maxSymbols,
        allowedStyles,
        sortOrder: 960,
      },
    });
    planIds.push(p.id);
    return p.id;
  };
  const user = async (planId: string | null, status: 'ACTIVE' | 'EXPIRED' = 'ACTIVE') => {
    const u = await prisma.user.create({
      data: {
        email: `ent-${randomUUID()}@example.com`,
        passwordHash: 'x',
        country: 'BD',
        status: 'ACTIVE',
      },
    });
    userIds.push(u.id);
    if (planId) await prisma.subscription.create({ data: { userId: u.id, planId, status } });
    return u.id;
  };

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    service = new EntitlementService(new UserSymbolRepository(prisma));
    for (let i = 0; i < 3; i++) {
      const name = `EN${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
      const s = await prisma.symbol.create({
        data: {
          name,
          assetClass: 'FX',
          digits: 5,
          pipSize: '0.0001',
          contractSize: '100000',
          feedSymbol: `${name}m`,
          sortOrder: 960 + i,
        },
      });
      symbolIds.push(s.id);
    }
  });

  afterAll(async () => {
    await prisma.userSymbol.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.subscription.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.plan.deleteMany({ where: { id: { in: planIds } } });
    await prisma.symbol.deleteMany({ where: { id: { in: symbolIds } } });
    await prisma.$disconnect();
  });

  it('saves a selection within the plan and refuses one over the limit', async () => {
    const [a, b, c] = symbolIds as [string, string, string];
    const id = await user(await plan(2, ['DAY', 'SWING']));
    const saved = await service.replaceSelection(id, [
      { symbolId: a, styles: ['DAY'] },
      { symbolId: b, styles: ['DAY', 'SWING'] },
    ]);
    expect(saved.symbols.map((s) => [s.symbolId, s.entitled])).toEqual([
      [a, true],
      [b, true],
    ]);
    const tooMany = await service
      .replaceSelection(
        id,
        [a, b, c].map((symbolId) => ({ symbolId, styles: ['DAY' as const] })),
      )
      .catch((e: unknown) => e);
    expect(tooMany).toBeInstanceOf(SymbolSelectionError);
    expect(tooMany).toMatchObject({ statusCode: 422, code: 'SYMBOL_LIMIT' });
    expect(await prisma.userSymbol.count({ where: { userId: id } })).toBe(2);

    await expect(
      service.replaceSelection(id, [{ symbolId: a, styles: ['SCALP'] }]),
    ).rejects.toMatchObject({ code: 'SYMBOL_SELECTION_INVALID' });
  });

  it('needs an active subscription', async () => {
    const none = await user(null);
    await expect(service.replaceSelection(none, [])).rejects.toBeInstanceOf(PaymentRequiredError);
    const expired = await user(await plan(5, ['DAY']), 'EXPIRED');
    await expect(service.replaceSelection(expired, [])).rejects.toBeInstanceOf(
      PaymentRequiredError,
    );
  });

  it('downgrade: extra symbols lose signals until the user picks which to keep', async () => {
    const [a, b, c] = symbolIds as [string, string, string];
    const big = await plan(3, ['DAY']);
    const id = await user(big);
    await service.replaceSelection(
      id,
      [a, b, c].map((symbolId) => ({ symbolId, styles: ['DAY' as const] })),
    );
    // Downgrade to a 1-symbol plan.
    await prisma.subscription.updateMany({
      where: { userId: id },
      data: { planId: await plan(1, ['DAY']) },
    });

    const over = await service.forUser(id);
    expect(over.overLimit).toBe(true);
    expect(over.symbols.filter((s) => s.entitled)).toHaveLength(1);
    expect(await service.isEntitled(id, over.symbols[0]?.symbolId ?? '', 'DAY')).toBe(true);

    const kept = await service.replaceSelection(id, [{ symbolId: c, styles: ['DAY'] }]);
    expect(kept.overLimit).toBe(false);
    expect(kept.symbols).toEqual([
      { symbolId: c, styles: ['DAY'], activeStyles: ['DAY'], entitled: true },
    ]);
  });

  it('lists the users entitled to a symbol and style', async () => {
    const [a, b] = symbolIds as [string, string];
    const fan = await plan(1, ['DAY', 'SWING']);
    const first = await user(fan);
    const second = await user(fan);
    const expired = await user(fan);
    await service.replaceSelection(first, [{ symbolId: a, styles: ['DAY'] }]);
    await service.replaceSelection(second, [{ symbolId: b, styles: ['SWING'] }]);
    await service.replaceSelection(expired, [{ symbolId: a, styles: ['DAY'] }]);
    await prisma.subscription.updateMany({
      where: { userId: expired },
      data: { status: 'EXPIRED' },
    });

    const forA = await service.entitledUsers(a, 'DAY');
    expect(forA).toContain(first);
    expect(forA).not.toContain(expired);
    expect(forA).not.toContain(second);
    expect(await service.entitledUsers(a, 'SWING')).not.toContain(first);
    expect(await service.entitledUsers(b, 'SWING')).toContain(second);
  });
});
