import { BaseRepository, inject, injectable } from '@app/core';
import type { AuditLog, Prisma, PrismaClient } from '@app/database';
import { API_TOKENS } from '../../bootstrap/tokens.js';

const withActor = {
  actor: { select: { id: true, email: true } },
} satisfies Prisma.AuditLogInclude;

export type AuditLogRow = Prisma.AuditLogGetPayload<{ include: typeof withActor }>;

/** Append-only audit trail (F-042). Rows are never updated. */
@injectable()
export class AuditRepository extends BaseRepository<
  AuditLog,
  Prisma.AuditLogWhereInput,
  Prisma.AuditLogUncheckedCreateInput,
  Prisma.AuditLogUncheckedUpdateInput,
  Prisma.AuditLogOrderByWithRelationInput
> {
  protected readonly entityName = 'AuditLog';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.auditLog);
  }

  async page(
    where: Prisma.AuditLogWhereInput,
    skip: number,
    take: number,
  ): Promise<{ rows: AuditLogRow[]; total: number }> {
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: withActor,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { rows, total };
  }
}
