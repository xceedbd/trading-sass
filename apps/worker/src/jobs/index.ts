import type { IClock, IManagedWorker, Logger } from '@app/core';
import type { Redis } from 'ioredis';
import { AnalysisWorker, type ICandleClosedHandler } from './analysis/analysis.worker.js';
import { BacktestWorker, type IBacktestExecutor } from './backtest/backtest.worker.js';
import { BillingWorker, type ISubscriptionSweeper } from './billing/billing.worker.js';
import {
  ExplanationWorker,
  type ISignalExplanationHandler,
} from './explanation/explanation.worker.js';
import { SignalDispatchWorker, type ISignalDispatch } from './dispatch/dispatch.worker.js';
import { ExecutionWorker, type IAutoTrader } from './execution/execution.worker.js';
import {
  NotificationsWorker,
  type INotificationDelivery,
} from './notifications/notifications.worker.js';
import {
  MarketDataWorker,
  type IBackfillScheduler,
  type IMarketFeed,
} from './market-data/market-data.worker.js';
import { HeartbeatWorker } from './system/heartbeat.worker.js';
import { MonitoringWorker, type ISystemMonitor } from './monitoring/monitoring.worker.js';
import {
  TradeManagementWorker,
  type ITradeSweeper,
} from './trade-management/trade-management.worker.js';
import { RedisHeartbeatStore } from './system/redis-heartbeat-store.js';

export interface WorkerDeps {
  logger: Logger;
  clock: IClock;
  redis: Redis;
  /** Present when DATABASE_URL is set. */
  billingSweeper?: ISubscriptionSweeper;
  /** Present when the database and the feed account are configured. */
  marketData?: { feed: IMarketFeed; scheduler: IBackfillScheduler };
  /** Present when DATABASE_URL is set. */
  backtests?: IBacktestExecutor;
  /** Present when DATABASE_URL is set. */
  analysis?: ICandleClosedHandler;
  /** Present when the database and ANTHROPIC_API_KEY are set. */
  explanations?: ISignalExplanationHandler;
  /** Present when DATABASE_URL is set. */
  notifications?: INotificationDelivery;
  /** Present when DATABASE_URL is set. */
  dispatch?: ISignalDispatch;
  /** Present when DATABASE_URL and METAAPI_TOKEN are set. */
  execution?: IAutoTrader;
  /** Present when DATABASE_URL and METAAPI_TOKEN are set. */
  tradeManagement?: ITradeSweeper;
  /** Always present in production (checks without a database are skipped). */
  monitor?: ISystemMonitor;
}

/** Every worker in the system. New workers (market data, execution...) are added here. */
export const createWorkers = (deps: WorkerDeps): IManagedWorker[] => [
  new HeartbeatWorker(deps.logger, deps.clock, new RedisHeartbeatStore(deps.redis)),
  ...(deps.billingSweeper === undefined
    ? []
    : [new BillingWorker(deps.logger, deps.clock, deps.billingSweeper)]),
  ...(deps.marketData === undefined
    ? []
    : [
        new MarketDataWorker(
          deps.logger,
          deps.clock,
          deps.marketData.feed,
          deps.marketData.scheduler,
        ),
      ]),
  ...(deps.backtests === undefined ? [] : [new BacktestWorker(deps.logger, deps.backtests)]),
  ...(deps.analysis === undefined ? [] : [new AnalysisWorker(deps.logger, deps.analysis)]),
  ...(deps.explanations === undefined
    ? []
    : [new ExplanationWorker(deps.logger, deps.explanations)]),
  ...(deps.notifications === undefined
    ? []
    : [new NotificationsWorker(deps.logger, deps.notifications)]),
  ...(deps.dispatch === undefined ? [] : [new SignalDispatchWorker(deps.logger, deps.dispatch)]),
  ...(deps.execution === undefined ? [] : [new ExecutionWorker(deps.logger, deps.execution)]),
  ...(deps.tradeManagement === undefined
    ? []
    : [new TradeManagementWorker(deps.logger, deps.tradeManagement)]),
  ...(deps.monitor === undefined ? [] : [new MonitoringWorker(deps.logger, deps.monitor)]),
];
