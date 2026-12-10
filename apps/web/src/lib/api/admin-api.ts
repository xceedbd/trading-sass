import type {
  AdminOverviewDto,
  AuditAction,
  AuditLogDto,
  AdminUserDto,
  AdminUserStatusDto,
  FailedJobDto,
  Paginated,
  SystemStatusDto,
  UserStatus,
} from '@app/shared';
import { ApiClient } from './api-client';

export interface AdminUserQuery {
  page: number;
  pageSize: number;
  q?: string | undefined;
  status?: UserStatus | undefined;
}

export interface AuditQuery {
  page: number;
  pageSize: number;
  action?: AuditAction | undefined;
  actor?: string | undefined;
  entity?: string | undefined;
}

/** Admin dashboard, user management (F-040) and the audit trail (F-042). */
export class AdminApi extends ApiClient {
  overview(): Promise<AdminOverviewDto> {
    return this.get('/admin/overview');
  }

  users(query: AdminUserQuery): Promise<Paginated<AdminUserDto>> {
    return this.getPage('/admin/users', { query: { ...query } });
  }

  user(id: string): Promise<AdminUserDto> {
    return this.get(`/admin/users/${encodeURIComponent(id)}`);
  }

  setStatus(id: string, dto: AdminUserStatusDto): Promise<AdminUserDto> {
    return this.put(`/admin/users/${encodeURIComponent(id)}/status`, dto);
  }

  failedJobs(queue: string, limit = 20): Promise<FailedJobDto[]> {
    return this.get(`/admin/queues/${encodeURIComponent(queue)}/failed`, { query: { limit } });
  }

  auditLogs(query: AuditQuery): Promise<Paginated<AuditLogDto>> {
    return this.getPage('/admin/audit-logs', { query: { ...query } });
  }

  /** Worker heartbeat, queue backlog, data feed and failed orders (F-043). */
  systemStatus(): Promise<SystemStatusDto> {
    return this.get('/monitoring/status');
  }
}
