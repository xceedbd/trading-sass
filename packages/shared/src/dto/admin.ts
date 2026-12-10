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
  /** Age of the oldest waiting job in ms (null when nothing waits). */
  oldestWaitingMs: number | null;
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

export type SystemCheckStatus = 'ok' | 'warn' | 'fail' | 'skipped';

/** Live system health for admins (F-043). */
export interface SystemStatusDto {
  /** Worst status of all checks (skipped ignored). */
  status: SystemCheckStatus;
  /** Last worker heartbeat; null = no worker seen recently. */
  workerHeartbeatAt: string | null;
  /** When the worker's monitor last ran; null = never / expired. */
  checkedAt: string | null;
  checks: { name: string; status: SystemCheckStatus; message: string; value: number | null }[];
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

/** Every action the audit log records (F-042). */
export const AUDIT_ACTIONS = [
  'LOGIN',
  'PASSWORD_RESET',
  'TWO_FACTOR_ON',
  'TWO_FACTOR_OFF',
  'BROKER_CONNECT',
  'BROKER_REMOVE',
  'AUTO_TRADE_ON',
  'AUTO_TRADE_OFF',
  'RISK_SETTINGS_UPDATE',
  'TRADE_PLACE',
  'USER_SUSPEND',
  'USER_REACTIVATE',
  'KILL_SWITCH_ON',
  'KILL_SWITCH_OFF',
  'PLAN_CREATE',
  'PLAN_UPDATE',
  'PLAN_DEACTIVATE',
  'SYMBOL_CREATE',
  'SYMBOL_UPDATE',
  'SYMBOL_HIDE',
  'SYMBOL_MAP_SAVE',
  'SYMBOL_MAP_REMOVE',
  'INVOICE_MARK_PAID',
  'ENGINE_CONFIG_CREATE',
  'ENGINE_CONFIG_ACTIVATE',
  'BACKTEST_START',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const auditLogQuerySchema = paginationQuerySchema.extend({
  action: z.enum(AUDIT_ACTIONS).optional(),
  /** Exact actor id, or part of the actor's email. */
  actor: z.string().trim().min(1).max(191).optional(),
  entity: z.string().trim().min(1).max(64).optional(),
  entityId: z.string().trim().min(1).max(64).optional(),
  from: z.iso
    .datetime({ offset: true })
    .transform((s) => new Date(s))
    .optional(),
  to: z.iso
    .datetime({ offset: true })
    .transform((s) => new Date(s))
    .optional(),
});
export type AuditLogQuery = z.output<typeof auditLogQuerySchema>;

export interface AuditLogDto {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  actor: { id: string; email: string } | null;
  ip: string | null;
  meta: unknown;
  createdAt: string;
}
