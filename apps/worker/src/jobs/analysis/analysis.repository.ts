import type { SignalCandidate } from '@app/analysis-engine';
import { BaseRepository } from '@app/core';
import {
  Prisma,
  type PrismaClient,
  type Signal,
  type SignalStatus,
  type TradingStyle,
} from '@app/database';

export const OPEN_SIGNAL_STATUSES: SignalStatus[] = ['PENDING', 'TRIGGERED', 'TP1_HIT'];

export interface AnalysisSymbol {
  id: string;
  name: string;
  digits: number;
  isActive: boolean;
}

export interface ActiveEngineConfig {
  id: string;
  style: TradingStyle;
  version: number;
  params: unknown;
}

export interface NewSignal {
  symbolId: string;
  engineConfigId: string;
  candidate: SignalCandidate;
  snapshot: Record<string, unknown>;
}

export interface LifecyclePatch {
  status: SignalStatus;
  triggeredAt: Date | null;
  closedAt: Date | null;
  resultR: string | null;
}

/** Signals, symbols and active engine configs for the analysis worker (F-028). */
export class AnalysisRepository extends BaseRepository<
  Signal,
  Prisma.SignalWhereInput,
  Prisma.SignalUncheckedCreateInput,
  Prisma.SignalUncheckedUpdateInput,
  Prisma.SignalOrderByWithRelationInput
> {
  protected readonly entityName = 'Signal';

  constructor(private readonly prisma: PrismaClient) {
    super(prisma.signal);
  }

  findSymbol(id: string): Promise<AnalysisSymbol | null> {
    return this.prisma.symbol.findUnique({
      where: { id },
      select: { id: true, name: true, digits: true, isActive: true },
    });
  }

  /** The newest active config of a style, or null. */
  activeConfig(style: TradingStyle): Promise<ActiveEngineConfig | null> {
    return this.prisma.engineConfig.findFirst({
      where: { style, isActive: true },
      orderBy: { version: 'desc' },
      select: { id: true, style: true, version: true, params: true },
    });
  }

  async hasOpenSignal(symbolId: string, style: TradingStyle): Promise<boolean> {
    const count = await this.prisma.signal.count({
      where: { symbolId, style, status: { in: OPEN_SIGNAL_STATUSES } },
    });
    return count > 0;
  }

  openSignals(symbolId: string): Promise<Signal[]> {
    return this.prisma.signal.findMany({
      where: { symbolId, status: { in: OPEN_SIGNAL_STATUSES } },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Inserts the signal; `null` when its dedupe key already exists (re-delivered candle close). */
  async createSignal({
    symbolId,
    engineConfigId,
    candidate: c,
    snapshot,
  }: NewSignal): Promise<Signal | null> {
    const d = (value: string): Prisma.Decimal => new Prisma.Decimal(value);
    try {
      return await this.prisma.signal.create({
        data: {
          symbolId,
          engineConfigId,
          style: c.style,
          direction: c.direction,
          entryLow: d(c.entryLow),
          entryHigh: d(c.entryHigh),
          entry: d(c.entry),
          stopLoss: d(c.stopLoss),
          takeProfit1: d(c.takeProfit1),
          takeProfitFinal: d(c.takeProfitFinal),
          riskReward: d(c.riskReward),
          score: c.score,
          confluenceCount: c.confluences.length,
          confluences: c.confluences as unknown as Prisma.InputJsonValue,
          timeframes: c.timeframes,
          analysisSnapshot: snapshot as Prisma.InputJsonValue,
          dedupeKey: c.dedupeKey,
          expiresAt: new Date(c.expiresAt),
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        return null;
      throw error;
    }
  }

  /** Only moves a signal that is still in `from` (a concurrent job can't overwrite a newer state). */
  async updateLifecycle(id: string, from: SignalStatus, patch: LifecyclePatch): Promise<boolean> {
    const result = await this.prisma.signal.updateMany({
      where: { id, status: from },
      data: {
        status: patch.status,
        triggeredAt: patch.triggeredAt,
        closedAt: patch.closedAt,
        resultR: patch.resultR === null ? null : new Prisma.Decimal(patch.resultR),
      },
    });
    return result.count === 1;
  }
}
