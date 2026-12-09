import type { SubscriptionEligibility } from '@app/shared';
import { ApiClient } from './api-client';

export class ConsentsApi extends ApiClient {
  eligibility(): Promise<SubscriptionEligibility> {
    return this.get('/consents/eligibility');
  }
}
