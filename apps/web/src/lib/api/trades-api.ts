import type { ManualTradeDto, Paginated, TradeDto, TradePreviewDto } from '@app/shared';
import { ApiClient } from './api-client';

/** Manual trades from signals (F-036). */
export class TradesApi extends ApiClient {
  preview(signalId: string, brokerAccountId: string): Promise<TradePreviewDto> {
    return this.get('/trades/preview', { query: { signalId, brokerAccountId } });
  }

  /** Same `idempotencyKey` twice returns the first trade instead of sending again. */
  place(dto: ManualTradeDto): Promise<TradeDto> {
    return this.post('/trades', dto);
  }

  list(page = 1, pageSize = 20): Promise<Paginated<TradeDto>> {
    return this.getPage('/trades', { query: { page, pageSize } });
  }
}
