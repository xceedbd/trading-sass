import { BaseRepository } from '@app/core';
import type { Prisma, PrismaClient, Signal } from '@app/database';

export type SignalToExplain = Signal & { symbol: { name: string } };

/** Reads a signal with its symbol and stores its AI explanation once (F-029). */
export class ExplanationRepository extends BaseRepository<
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

  findToExplain(id: string): Promise<SignalToExplain | null> {
    return this.prisma.signal.findUnique({
      where: { id },
      include: { symbol: { select: { name: true } } },
    });
  }

  /** Writes only if the signal has no explanation yet; false when another job got there first. */
  async saveExplanation(id: string, text: string, model: string): Promise<boolean> {
    const result = await this.prisma.signal.updateMany({
      where: { id, explanation: null },
      data: { explanation: text, explanationModel: model.slice(0, 64) },
    });
    return result.count === 1;
  }
}
