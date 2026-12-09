import { ApiClient } from './api-client';

export interface HealthReport {
  status: 'ok' | 'degraded';
  version: string;
  time: string;
  uptimeSeconds: number;
  checks: Record<string, 'up' | 'down'>;
}

export class HealthApi extends ApiClient {
  getHealth(signal?: AbortSignal): Promise<HealthReport> {
    return this.get<HealthReport>('/health', signal === undefined ? {} : { signal });
  }
}
