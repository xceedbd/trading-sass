import { BaseRepository } from '@app/core';
import type { Prisma, PrismaClient, Signal } from '@app/database';

export type SignalToDispatch = Signal & { symbol: { name: string; digits: number } };

/** Reads a stored signal with its symbol for fan-out (F-032). */
export class DispatchRepository extends BaseRepository<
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

  findToDispatch(id: string): Promise<SignalToDispatch | null> {
    return this.prisma.signal.findUnique({
      where: { id },
      include: { symbol: { select: { name: true, digits: true } } },
    });
  }
}
