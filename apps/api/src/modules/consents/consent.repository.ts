import { BaseRepository, inject, injectable } from '@app/core';
import type { Consent, ConsentType, Prisma, PrismaClient } from '@app/database';
import { API_TOKENS } from '../../bootstrap/tokens.js';

/** Append-only consent records (never updated or deleted). */
@injectable()
export class ConsentRepository extends BaseRepository<
  Consent,
  Prisma.ConsentWhereInput,
  Prisma.ConsentUncheckedCreateInput,
  Prisma.ConsentUpdateInput,
  Prisma.ConsentOrderByWithRelationInput
> {
  protected readonly entityName = 'Consent';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.consent);
  }

  /** The newest consent of each type for the user. */
  async latestByType(
    userId: string,
    types: readonly ConsentType[],
  ): Promise<Map<ConsentType, Consent>> {
    const rows = await this.prisma.consent.findMany({
      where: { userId, type: { in: [...types] } },
      orderBy: { createdAt: 'desc' },
    });
    const latest = new Map<ConsentType, Consent>();
    for (const row of rows) if (!latest.has(row.type)) latest.set(row.type, row);
    return latest;
  }
}
