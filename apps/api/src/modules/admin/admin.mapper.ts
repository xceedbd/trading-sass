import type { AdminUserDto } from '@app/shared';
import type { AdminUserRow } from './admin.repository.js';

/** User rows → admin API shape (no password hash, no 2FA secret). */
export class AdminMapper {
  static user(row: AdminUserRow, autoTradingAccounts: number): AdminUserDto {
    const sub = row.subscriptions[0];
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      status: row.status,
      emailVerified: row.emailVerifiedAt !== null,
      twoFactorEnabled: row.twoFactorEnabled,
      country: row.country,
      createdAt: row.createdAt.toISOString(),
      lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
      subscription:
        sub === undefined
          ? null
          : {
              status: sub.status,
              planCode: sub.plan.code,
              planName: sub.plan.name,
              currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
            },
      brokerAccounts: row._count.brokerAccounts,
      autoTradingAccounts,
      openTrades: row._count.trades,
    };
  }
}
