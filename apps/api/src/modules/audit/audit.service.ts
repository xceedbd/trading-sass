import { BaseService, inject, injectable, TOKENS, type Logger, type Paginated } from '@app/core';
import type { Prisma } from '@app/database';
import type { AuditAction, AuditLogDto, AuditLogQuery } from '@app/shared';
import { RequestContext } from '../../http/request-context.js';
import { AuditRepository } from './audit.repository.js';

export interface AuditEntry {
  /** Who did it; null for the system. */
  actorId: string | null;
  action: AuditAction;
  entity: string;
  entityId?: string | null;
  /** Defaults to the current request's IP. */
  ip?: string | null;
  /** What changed. Never secrets (passwords, codes, tokens). */
  meta?: Prisma.InputJsonValue;
}

/**
 * Records sensitive actions (who, what, when, from where) and lists them for
 * admins (F-042). Recording never fails the action it describes: the action
 * already happened, so a failed write is logged as an error instead.
 */
@injectable()
export class AuditService extends BaseService {
  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    private readonly repo: AuditRepository,
  ) {
    super(logger);
  }

  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.repo.create({
        actorId: entry.actorId,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        ip: entry.ip !== undefined ? entry.ip : (RequestContext.current()?.ip ?? null),
        ...(entry.meta === undefined ? {} : { meta: entry.meta }),
      });
    } catch (err) {
      this.logger.error(
        { err, action: entry.action, entity: entry.entity, entityId: entry.entityId },
        'audit log write failed',
      );
    }
  }

  async list(query: AuditLogQuery): Promise<Paginated<AuditLogDto>> {
    const where: Prisma.AuditLogWhereInput = {
      ...(query.action === undefined ? {} : { action: query.action }),
      ...(query.entity === undefined ? {} : { entity: query.entity }),
      ...(query.entityId === undefined ? {} : { entityId: query.entityId }),
      ...(query.actor === undefined
        ? {}
        : {
            OR: [{ actorId: query.actor }, { actor: { is: { email: { contains: query.actor } } } }],
          }),
      ...(query.from === undefined && query.to === undefined
        ? {}
        : {
            createdAt: {
              ...(query.from === undefined ? {} : { gte: query.from }),
              ...(query.to === undefined ? {} : { lt: query.to }),
            },
          }),
    };
    const { rows, total } = await this.repo.page(
      where,
      (query.page - 1) * query.pageSize,
      query.pageSize,
    );
    return {
      items: rows.map((r) => ({
        id: r.id,
        action: r.action,
        entity: r.entity,
        entityId: r.entityId,
        actor: r.actor,
        ip: r.ip,
        meta: r.meta,
        createdAt: r.createdAt.toISOString(),
      })),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }
}
