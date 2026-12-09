import type { DailyRiskState, Prisma, PrismaClient, RiskSettings } from '@app/database';

/** Prisma access for the trading risk domain (risk settings, daily state, app settings). */
export class TradingRepository {
  constructor(private readonly prisma: PrismaClient) {}

  riskSettings(userId: string): Promise<RiskSettings | null> {
    return this.prisma.riskSettings.findUnique({ where: { userId } });
  }

  saveRiskSettings(
    userId: string,
    data: Omit<Prisma.RiskSettingsUncheckedCreateInput, 'userId'>,
  ): Promise<RiskSettings> {
    return this.prisma.riskSettings.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
  }

  dailyState(userId: string, tradingDay: Date): Promise<DailyRiskState | null> {
    return this.prisma.dailyRiskState.findUnique({
      where: { userId_tradingDay: { userId, tradingDay } },
    });
  }

  /** Creates the day's row once; a concurrent create keeps the first starting balance. */
  async openDay(
    userId: string,
    tradingDay: Date,
    startingBalance: string,
  ): Promise<DailyRiskState> {
    return this.prisma.dailyRiskState.upsert({
      where: { userId_tradingDay: { userId, tradingDay } },
      create: { userId, tradingDay, startingBalance },
      update: {},
    });
  }

  /** Atomic add, so concurrent closes don't lose an amount. */
  addRealized(id: string, amount: string): Promise<DailyRiskState> {
    return this.prisma.dailyRiskState.update({
      where: { id },
      data: { realizedPnl: { increment: amount } },
    });
  }

  /** Sets the halt once; false when the day was already halted. */
  async halt(id: string, at: Date, reason: string): Promise<boolean> {
    const result = await this.prisma.dailyRiskState.updateMany({
      where: { id, haltedAt: null },
      data: { haltedAt: at, haltReason: reason.slice(0, 255) },
    });
    return result.count === 1;
  }

  setting(key: string): Promise<{ value: Prisma.JsonValue } | null> {
    return this.prisma.appSetting.findUnique({ where: { key }, select: { value: true } });
  }

  async saveSetting(key: string, value: Prisma.InputJsonValue, by: string | null): Promise<void> {
    await this.prisma.appSetting.upsert({
      where: { key },
      create: { key, value, updatedBy: by },
      update: { value, updatedBy: by },
    });
  }
}
