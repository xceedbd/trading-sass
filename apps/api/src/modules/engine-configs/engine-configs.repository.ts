import { BaseRepository, inject, injectable } from '@app/core';
import type { EngineConfig, Prisma, PrismaClient, TradingStyle } from '@app/database';
import { API_TOKENS } from '../../bootstrap/tokens.js';

const withCounts = {
  _count: { select: { signals: true, backtestRuns: true } },
} satisfies Prisma.EngineConfigInclude;

export type EngineConfigRow = Prisma.EngineConfigGetPayload<{ include: typeof withCounts }>;

export interface ConfigAudit {
  actorId: string;
  ip: string | null;
}

/** Versioned engine configs (F-041). Rows are never updated except `isActive`. */
@injectable()
export class EngineConfigsRepository extends BaseRepository<
  EngineConfig,
  Prisma.EngineConfigWhereInput,
  Prisma.EngineConfigUncheckedCreateInput,
  Prisma.EngineConfigUncheckedUpdateInput,
  Prisma.EngineConfigOrderByWithRelationInput
> {
  protected readonly entityName = 'EngineConfig';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.engineConfig);
  }

  list(style: TradingStyle | undefined): Promise<EngineConfigRow[]> {
    return this.prisma.engineConfig.findMany({
      where: style === undefined ? {} : { style },
      include: withCounts,
      orderBy: [{ style: 'asc' }, { version: 'desc' }],
    });
  }

  one(id: string): Promise<EngineConfigRow | null> {
    return this.prisma.engineConfig.findUnique({ where: { id }, include: withCounts });
  }

  /** Stores the next version of a style (unique on style + version) with its audit row. */
  async createVersion(
    data: { style: TradingStyle; params: Prisma.InputJsonValue; notes: string | null },
    audit: ConfigAudit,
  ): Promise<EngineConfig> {
    return this.prisma.$transaction(async (tx) => {
      const last = await tx.engineConfig.findFirst({
        where: { style: data.style },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const row = await tx.engineConfig.create({
        data: { ...data, version: (last?.version ?? 0) + 1, createdBy: audit.actorId },
      });
      await tx.auditLog.create({
        data: {
          actorId: audit.actorId,
          action: 'ENGINE_CONFIG_CREATE',
          entity: 'EngineConfig',
          entityId: row.id,
          ip: audit.ip,
          meta: { style: row.style, version: row.version },
        },
      });
      return row;
    });
  }

  /**
   * Makes one version the only active config of its style. Live analysis reads
   * the active version on every run, so the switch applies at the next candle.
   */
  async activate(config: EngineConfig, audit: ConfigAudit): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.engineConfig.findMany({
        where: { style: config.style, isActive: true, id: { not: config.id } },
        select: { version: true },
      });
      await tx.engineConfig.updateMany({
        where: { style: config.style, isActive: true, id: { not: config.id } },
        data: { isActive: false },
      });
      await tx.engineConfig.update({ where: { id: config.id }, data: { isActive: true } });
      await tx.auditLog.create({
        data: {
          actorId: audit.actorId,
          action: 'ENGINE_CONFIG_ACTIVATE',
          entity: 'EngineConfig',
          entityId: config.id,
          ip: audit.ip,
          meta: {
            style: config.style,
            version: config.version,
            previous: before.map((b) => b.version),
          },
        },
      });
    });
  }
}
