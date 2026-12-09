import { BaseRepository } from '@app/core';
import type {
  Notification,
  NotificationChannel,
  Prisma,
  PrismaClient,
  PushSubscription,
} from '@app/database';
import { DEFAULT_PREFERENCES, type Preferences } from './notification-policy.js';

export interface NewNotification {
  userId: string;
  signalId: string | null;
  channel: NotificationChannel;
  type: string;
  title: string;
  body: string;
  /** IN_APP rows are stored as already delivered. */
  sentAt: Date | null;
}

export type NotificationToSend = Notification & {
  user: { telegramChatId: string | null; pushSubscriptions: PushSubscription[] };
};

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string | null;
}

/** Notifications, preferences, Telegram chat ids and push subscriptions (F-031). */
export class NotificationRepository extends BaseRepository<
  Notification,
  Prisma.NotificationWhereInput,
  Prisma.NotificationUncheckedCreateInput,
  Prisma.NotificationUncheckedUpdateInput,
  Prisma.NotificationOrderByWithRelationInput
> {
  protected readonly entityName = 'Notification';

  constructor(private readonly prisma: PrismaClient) {
    super(prisma.notification);
  }

  async preferences(userId: string): Promise<Preferences> {
    const row = await this.prisma.notificationPreference.findUnique({ where: { userId } });
    if (!row) return { ...DEFAULT_PREFERENCES };
    const { userId: _u, updatedAt: _t, emailEnabled: _e, ...prefs } = row;
    return prefs;
  }

  async savePreferences(userId: string, prefs: Preferences): Promise<void> {
    const data = {
      ...prefs,
      quietHours: (prefs.quietHours ?? null) as Prisma.InputJsonValue | typeof Prisma.DbNull,
    };
    await this.prisma.notificationPreference.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
  }

  async reach(userId: string): Promise<{ telegramChatId: string | null; pushCount: number }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { telegramChatId: true, _count: { select: { pushSubscriptions: true } } },
    });
    return {
      telegramChatId: user?.telegramChatId ?? null,
      pushCount: user?._count.pushSubscriptions ?? 0,
    };
  }

  /** Already notified about this signal (re-delivered dispatch job). */
  async existsFor(userId: string, signalId: string, type: string): Promise<boolean> {
    const count = await this.prisma.notification.count({ where: { userId, signalId, type } });
    return count > 0;
  }

  createAll(rows: readonly NewNotification[]): Promise<Notification[]> {
    return this.prisma.$transaction(
      rows.map((r) =>
        this.prisma.notification.create({
          data: { ...r, status: r.sentAt === null ? 'QUEUED' : 'SENT' },
        }),
      ),
    );
  }

  findToSend(id: string): Promise<NotificationToSend | null> {
    return this.prisma.notification.findUnique({
      where: { id },
      include: { user: { select: { telegramChatId: true, pushSubscriptions: true } } },
    });
  }

  /** Final state, only from QUEUED (a retried job can't flip a finished row). */
  async finish(id: string, outcome: { sentAt: Date } | { error: string }): Promise<boolean> {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, status: 'QUEUED' },
      data:
        'sentAt' in outcome
          ? { status: 'SENT', sentAt: outcome.sentAt, error: null }
          : { status: 'FAILED', error: outcome.error.slice(0, 500) },
    });
    return count === 1;
  }

  latestFor(userId: string, take: number): Promise<Notification[]> {
    return this.prisma.notification.findMany({
      where: { userId, channel: 'IN_APP' },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  // --- Telegram ---

  /** Links the chat to the user; a chat linked to another account moves here. */
  async linkTelegram(userId: string, chatId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.user.updateMany({
        where: { telegramChatId: chatId, id: { not: userId } },
        data: { telegramChatId: null },
      }),
      this.prisma.user.update({ where: { id: userId }, data: { telegramChatId: chatId } }),
    ]);
  }

  async unlinkTelegram(userId: string, chatId?: string): Promise<void> {
    await this.prisma.user.updateMany({
      where: { id: userId, ...(chatId === undefined ? {} : { telegramChatId: chatId }) },
      data: { telegramChatId: null },
    });
  }

  // --- Web push ---

  /** One row per endpoint; a browser re-subscribing (or changing user) replaces it. */
  async savePushSubscription(userId: string, sub: PushSubscriptionInput): Promise<void> {
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: sub.endpoint },
      create: { userId, ...sub },
      update: { userId, p256dh: sub.p256dh, auth: sub.auth, userAgent: sub.userAgent },
    });
  }

  async removePushSubscription(endpoint: string, userId?: string): Promise<boolean> {
    const { count } = await this.prisma.pushSubscription.deleteMany({
      where: { endpoint, ...(userId === undefined ? {} : { userId }) },
    });
    return count > 0;
  }
}
