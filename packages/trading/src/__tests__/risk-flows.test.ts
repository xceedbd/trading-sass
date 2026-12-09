import { FixedClock, LoggerFactory } from '@app/core';
import { DatabaseClient, type PrismaClient } from '@app/database';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DailyLossGuard,
  DEFAULT_RISK_SETTINGS,
  KILL_SWITCH_KEY,
  KillSwitch,
  RiskGate,
  RiskSettingsService,
  TradingRepository,
} from '../index.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const logger = LoggerFactory.silent();

describe.runIf(Boolean(dbUrl))('risk domain with MySQL', () => {
  let prisma: PrismaClient;
  let repo: TradingRepository;
  const userIds: string[] = [];
  let savedSwitch: { value: unknown } | null = null;
  const clock = new FixedClock('2026-12-09T12:00:00Z');

  const user = async () => {
    const u = await prisma.user.create({
      data: { email: `risk-${randomUUID()}@example.com`, passwordHash: 'x' },
    });
    userIds.push(u.id);
    return u.id;
  };

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    repo = new TradingRepository(prisma);
    savedSwitch = await prisma.appSetting.findUnique({ where: { key: KILL_SWITCH_KEY } });
  });
  afterAll(async () => {
    await prisma.dailyRiskState.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.riskSettings.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    if (savedSwitch === null) {
      await prisma.appSetting.deleteMany({ where: { key: KILL_SWITCH_KEY } });
    } else {
      await prisma.appSetting.update({
        where: { key: KILL_SWITCH_KEY },
        data: { value: savedSwitch.value as object },
      });
    }
    await prisma.$disconnect();
  });

  it('stores risk settings with defaults until saved', async () => {
    const service = new RiskSettingsService(repo);
    const id = await user();
    await expect(service.get(id)).resolves.toEqual(DEFAULT_RISK_SETTINGS);
    const saved = await service.save(id, {
      riskPercent: '0.5',
      dailyLossLimitPct: '4',
      maxOpenTrades: 2,
      autoTradeStyles: ['DAY', 'DAY', 'SWING'],
      maxSpreadPoints: 30,
    });
    expect(saved).toEqual({
      riskPercent: '0.50',
      dailyLossLimitPct: '4.00',
      maxOpenTrades: 2,
      autoTradeStyles: ['DAY', 'SWING'],
      maxSpreadPoints: 30,
    });
    await expect(service.get(id)).resolves.toEqual(saved);
  });

  it('opens the day once when two first calls race', async () => {
    const id = await user();
    const day = new Date('2026-12-09T00:00:00Z');
    const rows = await Promise.all(
      Array.from({ length: 6 }, (_, i) => repo.openDay(id, day, String(1000 + i))),
    );
    expect(new Set(rows.map((r) => r.id)).size).toBe(1);
    expect(await prisma.dailyRiskState.count({ where: { userId: id } })).toBe(1);
  });

  it('halts auto trading once the day’s realized loss reaches the limit, once', async () => {
    const guard = new DailyLossGuard(repo, clock, 120);
    const id = await user();
    expect(await guard.peek(id, '3')).toBeNull();
    const opened = await guard.today(id, '1000', '3');
    expect(opened).toMatchObject({
      tradingDay: '2026-12-09',
      startingBalance: '1000.00',
      lossLimit: '30.00',
      halted: false,
      resumesAt: '2026-12-09T22:00:00.000Z',
    });
    // A later balance doesn't move the day's starting point.
    expect((await guard.today(id, '900', '3')).startingBalance).toBe('1000.00');

    const first = await guard.recordClosedTrade(id, '-20.00', '1000', '3');
    expect(first).toMatchObject({ newlyHalted: false, status: { realizedPnl: '-20.00' } });
    const win = await guard.recordClosedTrade(id, '5.50', '980', '3');
    expect(win.status.realizedPnl).toBe('-14.50');
    const breach = await guard.recordClosedTrade(id, '-15.50', '985.5', '3');
    expect(breach.newlyHalted).toBe(true);
    expect(breach.status).toMatchObject({
      realizedPnl: '-30.00',
      halted: true,
      haltReason: 'Daily loss limit of 3.00% reached',
    });
    const after = await guard.recordClosedTrade(id, '-1', '970', '3');
    expect(after.newlyHalted).toBe(false);

    // Next broker day starts fresh.
    const tomorrow = new DailyLossGuard(repo, new FixedClock('2026-12-09T22:30:00Z'), 120);
    expect(await tomorrow.today(id, '969', '3')).toMatchObject({
      tradingDay: '2026-12-10',
      halted: false,
    });
  });

  it('kill switch and the risk gate block auto trades', async () => {
    const killSwitch = new KillSwitch(logger, clock, repo);
    const gate = new RiskGate(killSwitch, new DailyLossGuard(repo, clock, 0));
    const id = await user();
    const settings = {
      ...DEFAULT_RISK_SETTINGS,
      autoTradeStyles: ['DAY' as const],
      maxSpreadPoints: 20,
    };
    await killSwitch.set(false, null, 'admin');
    await expect(
      gate.check({
        userId: id,
        style: 'DAY',
        balance: '1000',
        openTrades: 0,
        spreadPoints: 10,
        settings,
      }),
    ).resolves.toEqual([]);
    await expect(
      gate.check({
        userId: id,
        style: 'SCALP',
        balance: '1000',
        openTrades: 3,
        spreadPoints: 25,
        settings,
      }),
    ).resolves.toEqual(['STYLE_NOT_AUTO_TRADED', 'MAX_OPEN_TRADES', 'SPREAD_TOO_WIDE']);

    const state = await killSwitch.set(true, 'Broker outage', 'admin-id');
    expect(state).toMatchObject({ halted: true, reason: 'Broker outage', by: 'admin-id' });
    await expect(killSwitch.state()).resolves.toMatchObject({ halted: true, by: 'admin-id' });
    await expect(
      gate.check({ userId: id, style: 'DAY', balance: '1000', openTrades: 0, settings }),
    ).resolves.toEqual(['KILL_SWITCH']);

    // The seeded bare boolean is read as-is.
    await prisma.appSetting.update({ where: { key: KILL_SWITCH_KEY }, data: { value: false } });
    await expect(killSwitch.state()).resolves.toEqual({
      halted: false,
      reason: null,
      at: null,
      by: null,
    });

    // A broken value fails closed.
    await prisma.appSetting.update({ where: { key: KILL_SWITCH_KEY }, data: { value: 'yes' } });
    await expect(killSwitch.state()).resolves.toMatchObject({ halted: true });
  });
});
