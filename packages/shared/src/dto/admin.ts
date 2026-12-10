import { z } from 'zod';
import {
  USER_STATUSES,
  type Role,
  type SubscriptionStatus,
  type UserStatus,
} from '../enums/index.js';
import { paginationQuerySchema } from './common.js';

export interface QueueCountsDto {
  queue: string;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
}

export interface FailedJobDto {
  id: string;
  name: string;
  reason: string;
  attempts: number;
  failedAt: string | null;
}

/** Admin dashboard numbers (F-040). Money as decimal strings. */
export interface AdminOverviewDto {
  generatedAt: string;
  users: {
    total: number;
    active: number;
    pendingVerification: number;
    suspended: number;
    newLast7Days: number;
  };
  subscriptions: {
    byStatus: Partial<Record<SubscriptionStatus, number>>;
    /** Paying (ACTIVE) subscriptions per plan. */
    byPlan: { planId: string; code: string; name: string; priceUsd: string; active: number }[];
  };
  /** Monthly recurring revenue: the plan price of every ACTIVE subscription (trials excluded). */
  mrrUsd: string;
  signals: { last24h: number; last7d: number; open: number };
  trades: { open: number; openedToday: number; closedToday: number; failedToday: number };
  queues: QueueCountsDto[];
}

export const adminUserListQuerySchema = paginationQuerySchema.extend({
  /** Matches email or name. */
  q: z.string().trim().min(1).max(100).optional(),
  status: z.enum(USER_STATUSES).optional(),
});
export type AdminUserListQuery = z.output<typeof adminUserListQuerySchema>;

export interface AdminUserDto {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  status: UserStatus;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  country: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  subscription: {
    status: SubscriptionStatus;
    planCode: string;
    planName: string;
    currentPeriodEnd: string | null;
  } | null;
  brokerAccounts: number;
  autoTradingAccounts: number;
  openTrades: number;
}

/** Suspend (sign out everywhere, auto trading off) or reactivate a customer. */
export const adminUserStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  reason: z.string().trim().min(3).max(200),
});
export type AdminUserStatusDto = z.output<typeof adminUserStatusSchema>;

export const failedJobsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
