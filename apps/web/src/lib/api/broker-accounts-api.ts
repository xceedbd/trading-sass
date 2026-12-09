import type { AutoTradingUpdateDto, BrokerAccountDto, ConnectBrokerAccountDto } from '@app/shared';
import { ApiClient } from './api-client';

/** The customer's MT4/MT5 connections (F-034, F-037). */
export class BrokerAccountsApi extends ApiClient {
  list(): Promise<BrokerAccountDto[]> {
    return this.get('/broker-accounts');
  }

  /**
   * The password goes to the API once and is never kept in the browser.
   * Status PENDING means the broker is still being detected: send the same details again.
   */
  connect(dto: ConnectBrokerAccountDto): Promise<BrokerAccountDto> {
    return this.post('/broker-accounts', dto);
  }

  refresh(id: string): Promise<BrokerAccountDto> {
    return this.post(`/broker-accounts/${encodeURIComponent(id)}/refresh`);
  }

  setAutoTrading(id: string, dto: AutoTradingUpdateDto): Promise<BrokerAccountDto> {
    return this.put(`/broker-accounts/${encodeURIComponent(id)}/auto-trading`, dto);
  }

  remove(id: string): Promise<void> {
    return this.delete(`/broker-accounts/${encodeURIComponent(id)}`);
  }
}
