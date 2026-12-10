import type {
  BacktestRunDto,
  BacktestTradeDto,
  EngineConfigDto,
  Paginated,
  TradingStyle,
} from '@app/shared';
import { ApiClient } from './api-client';

export interface NewBacktest {
  style: TradingStyle;
  engineConfigId?: string;
  symbolIds: string[];
  from: string;
  to: string;
  spreadPoints: number;
  commissionPoints: number;
  lookbackBars: number;
}

/** Admin: engine config versions and backtest runs (F-041). */
export class EngineApi extends ApiClient {
  configs(style?: TradingStyle): Promise<EngineConfigDto[]> {
    return this.get('/admin/engine-configs', { query: { style } });
  }

  defaults(style: TradingStyle): Promise<Record<string, unknown>> {
    return this.get(`/admin/engine-configs/defaults/${style}`);
  }

  saveConfig(dto: {
    style: TradingStyle;
    params: Record<string, unknown>;
    notes?: string;
  }): Promise<EngineConfigDto> {
    return this.post('/admin/engine-configs', dto);
  }

  activate(id: string): Promise<EngineConfigDto> {
    return this.post(`/admin/engine-configs/${encodeURIComponent(id)}/activate`);
  }

  backtests(page = 1, pageSize = 20): Promise<Paginated<BacktestRunDto>> {
    return this.getPage('/admin/backtests', { query: { page, pageSize } });
  }

  backtest(id: string): Promise<BacktestRunDto> {
    return this.get(`/admin/backtests/${encodeURIComponent(id)}`);
  }

  backtestTrades(id: string): Promise<BacktestTradeDto[]> {
    return this.get(`/admin/backtests/${encodeURIComponent(id)}/trades`);
  }

  startBacktest(dto: NewBacktest): Promise<BacktestRunDto> {
    return this.post('/admin/backtests', dto);
  }
}
