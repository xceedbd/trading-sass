import { BaseRepository } from '@app/core';
import type {
  Plan,
  Prisma,
  PrismaClient,
  Subscription,
  SubscriptionStatus,
  User,
} from '@app/database';
import type { SubscriptionState } from './subscription-lifecycle.js';

export type SubscriptionWithRefs = Subscription & { plan: Plan; user: Pick<User, 'id' | 'email'> };

export class SubscriptionRepository extends BaseRepository<
  Subscription,
  Prisma.SubscriptionWhereInput,
  Prisma.SubscriptionUncheckedCreateInput,
  Prisma.SubscriptionUncheckedUpdateInput,
  Prisma.SubscriptionOrderByWithRelationInput
> {
  protected readonly entityName = 'Subscription';

  constructor(private readonly prisma: PrismaClient) {
    super(prisma.subscription);
  }

  /** The user's latest subscription that isn't cancelled. */
  currentForUser(userId: string): Promise<(Subscription & { plan: Plan }) | null> {
    return this.prisma.subscription.findFirst({
      where: { userId, status: { not: 'CANCELLED' } },
      orderBy: { createdAt: 'desc' },
      include: { plan: true },
    });
  }

  /** ACTIVE subscriptions past their end, GRACE ones past grace. */
  dueForTransition(now: Date, take = 500): Promise<Subscription[]> {
    return this.prisma.subscription.findMany({
      where: {
        OR: [
          { status: 'ACTIVE', currentPeriodEnd: { lte: now } },
          { status: 'GRACE', graceUntil: { lte: now } },
        ],
      },
      take,
    });
  }

  /** Paying subscriptions ending on or before `endsBefore` (candidates for a renewal invoice). */
  endingBefore(endsBefore: Date, take = 500): Promise<SubscriptionWithRefs[]> {
    return this.prisma.subscription.findMany({
      where: { status: { in: ['ACTIVE', 'GRACE'] }, currentPeriodEnd: { lte: endsBefore } },
      include: { plan: true, user: { select: { id: true, email: true } } },
      take,
    });
  }

  /** Applies `next` only if the row is still in `from` (safe with several workers). */
  async transition(
    id: string,
    from: SubscriptionStatus,
    next: SubscriptionState,
  ): Promise<boolean> {
    const { count } = await this.prisma.subscription.updateMany({
      where: { id, status: from },
      data: { status: next.status, graceUntil: next.graceUntil },
    });
    return count === 1;
  }
}
