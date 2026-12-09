import type { RiskOverviewDto, RiskSettingsDto } from '@app/shared';
import { ApiClient } from './api-client';

/** Customer risk settings and today's daily-loss state (F-035). */
export class RiskApi extends ApiClient {
  overview(): Promise<RiskOverviewDto> {
    return this.get('/risk');
  }

  save(dto: RiskSettingsDto): Promise<RiskOverviewDto> {
    return this.put('/risk/settings', dto);
  }
}
