import { BaseRepository, inject, injectable } from '@app/core';
import type {
  BacktestRun,
  BacktestTrade,
  EngineConfig,
  Prisma,
  PrismaClient,
  TradingStyle,
} from '@app/database';
import { API_TOKENS } from '../../bootstrap/tokens.js';

export type BacktestRunWithConfig = BacktestRun & { engineConfig: { version: number } };

@injectable()
export class BacktestsRepository extends BaseRepository<
  BacktestRun,
  Prisma.BacktestRunWhereInput,
  Prisma.BacktestRunUncheckedCreateInput,
  Prisma.BacktestRunUncheckedUpdateInput,
  Prisma.BacktestRunOrderByWithRelationInput
> {
  protected readonly entityName = 'BacktestRun';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.backtestRun);
  }

  findWithConfig(id: string): Promise<BacktestRunWithConfig | null> {
    return this.prisma.backtestRun.findUnique({
      where: { id },
      include: { engineConfig: { select: { version: true } } },
    });
  }

  async page(
    style: TradingStyle | undefined,
    page: number,
    pageSize: number,
  ): Promise<{ items: BacktestRunWithConfig[]; total: number }> {
    const where = style === undefined ? {} : { style };
    const [items, total] = await Promise.all([
      this.prisma.backtestRun.findMany({
        where,
        include: { engineConfig: { select: { version: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.backtestRun.count({ where }),
    ]);
    return { items, total };
  }

  trades(runId: string): Promise<BacktestTrade[]> {
    return this.prisma.backtestTrade.findMany({
      where: { runId },
      orderBy: [{ entryTime: 'asc' }, { id: 'asc' }],
    });
  }

  engineConfig(id: string): Promise<EngineConfig | null> {
    return this.prisma.engineConfig.findUnique({ where: { id } });
  }

  activeEngineConfig(style: TradingStyle): Promise<EngineConfig | null> {
    return this.prisma.engineConfig.findFirst({
      where: { style, isActive: true },
      orderBy: { version: 'desc' },
    });
  }

  countSymbols(ids: readonly string[]): Promise<number> {
    return this.prisma.symbol.count({ where: { id: { in: [...ids] } } });
  }
}
