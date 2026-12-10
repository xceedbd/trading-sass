import {
  ALL_QUEUE_NAMES,
  BaseService,
  ConflictError,
  ForbiddenError,
  inject,
  injectable,
  NotFoundError,
  TOKENS,
  ValidationError,
  type IClock,
  type IQueueMonitor,
  type Logger,
  type Paginated,
  type QueueName,
} from '@app/core';
import { Prisma } from '@app/database';
import type {
  AdminOverviewDto,
  AdminUserDto,
  AdminUserListQuery,
  AdminUserStatusDto,
  FailedJobDto,
} from '@app/shared';
import type { ClientMeta } from '../../http/client-meta.js';
import { AdminMapper } from './admin.mapper.js';
import { AdminRepository } from './admin.repository.js';

const DAY_MS = 86_400_000;

/**
 * Admin dashboard and user management (F-040): business numbers, queue
 * health, customer search, suspend / reactivate.
 */
@injectable()
export class AdminService extends BaseService {
  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) private readonly clock: IClock,
    @inject(TOKENS.QueueMonitor) private readonly queues: IQueueMonitor,
    private readonly repo: AdminRepository,
  ) {
    super(logger);
  }

  async overview(): Promise<AdminOverviewDto> {
    const now = this.clock.now();
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const [users, subs, signals, trades, queues] = await Promise.all([
      this.repo.userCounts(new Date(now.getTime() - 7 * DAY_MS)),
      this.repo.subscriptionCounts(),
      this.repo.signalCounts(
        new Date(now.getTime() - DAY_MS),
        new Date(now.getTime() - 7 * DAY_MS),
      ),
      this.repo.tradeCounts(dayStart),
      this.queueCounts(),
    ]);
    const byUserStatus = new Map(users.byStatus.map((r) => [r.status, r.count]));
    const mrr = subs.byPlan.reduce(
      (sum, p) => sum.plus(new Prisma.Decimal(p.priceUsd).times(p.active)),
      new Prisma.Decimal(0),
    );
    return {
      generatedAt: now.toISOString(),
      users: {
        total: users.byStatus.reduce((n, r) => n + r.count, 0),
        active: byUserStatus.get('ACTIVE') ?? 0,
        pendingVerification: byUserStatus.get('PENDING_VERIFICATION') ?? 0,
        suspended: (byUserStatus.get('SUSPENDED') ?? 0) + (byUserStatus.get('BANNED') ?? 0),
        newLast7Days: users.recent,
      },
      subscriptions: {
        byStatus: Object.fromEntries(subs.byStatus.map((r) => [r.status, r.count])),
        byPlan: subs.byPlan.map((p) => ({
          planId: p.id,
          code: p.code,
          name: p.name,
          priceUsd: new Prisma.Decimal(p.priceUsd).toFixed(2),
          active: p.active,
        })),
      },
      mrrUsd: mrr.toFixed(2),
      signals,
      trades,
      queues,
    };
  }

  async users(query: AdminUserListQuery): Promise<Paginated<AdminUserDto>> {
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(query.status === undefined ? {} : { status: query.status }),
      ...(query.q === undefined
        ? {}
        : { OR: [{ email: { contains: query.q } }, { name: { contains: query.q } }] }),
    };
    const { rows, total } = await this.repo.users(
      where,
      (query.page - 1) * query.pageSize,
      query.pageSize,
    );
    const auto = await this.repo.autoTradingCounts(rows.map((r) => r.id));
    return {
      items: rows.map((r) => AdminMapper.user(r, auto.get(r.id) ?? 0)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async user(id: string): Promise<AdminUserDto> {
    const found = await this.repo.user(id);
    if (found === null) throw new NotFoundError('User', id);
    return AdminMapper.user(found.row, found.autoTrading);
  }

  /**
   * Suspend signs the customer out everywhere and turns auto trading off
   * (open positions stay with the broker). Admins can't change themselves or
   * another admin; banned users stay banned. Repeating a change is a no-op.
   */
  async setStatus(
    actorId: string,
    userId: string,
    dto: AdminUserStatusDto,
    meta: ClientMeta,
  ): Promise<AdminUserDto> {
    if (actorId === userId) throw new ForbiddenError('You cannot change your own status');
    const found = await this.repo.user(userId);
    if (found === null) throw new NotFoundError('User', userId);
    const { row } = found;
    if (row.role === 'ADMIN') throw new ForbiddenError('Admins cannot be suspended here');
    if (row.status === 'BANNED') throw new ConflictError('This user is banned');
    const target =
      dto.status === 'SUSPENDED'
        ? 'SUSPENDED'
        : row.emailVerifiedAt === null
          ? 'PENDING_VERIFICATION'
          : 'ACTIVE';
    const suspended = row.status === 'SUSPENDED';
    if (suspended === (target === 'SUSPENDED')) return AdminMapper.user(row, found.autoTrading);
    await this.repo.setStatus(
      userId,
      target,
      { actorId, reason: dto.reason, ip: meta.ip, from: row.status },
      this.clock.now(),
    );
    this.logger.warn({ actorId, userId, from: row.status, to: target }, 'user status changed');
    return this.user(userId);
  }

  async failedJobs(queue: string, limit: number): Promise<FailedJobDto[]> {
    if (!(ALL_QUEUE_NAMES as readonly string[]).includes(queue)) {
      throw new ValidationError(`Unknown queue ${queue}`);
    }
    return this.queues.failed(queue as QueueName, limit);
  }

  /** Queue numbers are optional on the dashboard: Redis trouble must not hide the rest. */
  private async queueCounts(): Promise<AdminOverviewDto['queues']> {
    try {
      return await this.queues.counts();
    } catch (err) {
      this.logger.error({ err }, 'queue counts unavailable');
      return [];
    }
  }
}
