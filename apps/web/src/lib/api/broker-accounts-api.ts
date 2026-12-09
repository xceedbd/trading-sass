import type { BrokerAccountDto } from '@app/shared';
import { ApiClient } from './api-client';

/** The customer's MT4/MT5 connections (F-034). Connect/remove pages come with F-039. */
export class BrokerAccountsApi extends ApiClient {
  list(): Promise<BrokerAccountDto[]> {
    return this.get('/broker-accounts');
  }
}
