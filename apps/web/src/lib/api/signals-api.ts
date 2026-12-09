import type {
  Paginated,
  SignalAlertDto,
  SignalCandleDto,
  SignalDetailDto,
  SignalStatsDto,
  SignalStatus,
  TradingStyle,
} from '@app/shared';
import { ApiClient } from './api-client';

export interface SignalListParams {
  page?: number;
  pageSize?: number;
  style?: TradingStyle | undefined;
  status?: SignalStatus | undefined;
}

/** Signals on the customer's plan (F-033). */
export class SignalsApi extends ApiClient {
  list(params: SignalListParams = {}): Promise<Paginated<SignalAlertDto>> {
    return this.getPage('/signals', {
      query: {
        page: params.page,
        pageSize: params.pageSize,
        style: params.style,
        status: params.status,
      },
    });
  }

  stats(): Promise<SignalStatsDto> {
    return this.get('/signals/stats');
  }

  detail(id: string): Promise<SignalDetailDto> {
    return this.get(`/signals/${encodeURIComponent(id)}`);
  }

  candles(id: string): Promise<SignalCandleDto[]> {
    return this.get(`/signals/${encodeURIComponent(id)}/candles`);
  }
}
