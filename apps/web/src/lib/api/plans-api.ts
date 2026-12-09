import type { PlanDto } from '@app/shared';
import { ApiClient } from './api-client';

export class PlansApi extends ApiClient {
  list(): Promise<PlanDto[]> {
    return this.get('/plans');
  }

  byCode(code: string): Promise<PlanDto> {
    return this.get(`/plans/${encodeURIComponent(code)}`);
  }
}
