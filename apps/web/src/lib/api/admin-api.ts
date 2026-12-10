import type {
  AdminOverviewDto,
  AdminUserDto,
  AdminUserStatusDto,
  FailedJobDto,
  Paginated,
  UserStatus,
} from '@app/shared';
import { ApiClient } from './api-client';

export interface AdminUserQuery {
  page: number;
  pageSize: number;
  q?: string | undefined;
  status?: UserStatus | undefined;
}

/** Admin dashboard and user management (F-040). */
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
}
