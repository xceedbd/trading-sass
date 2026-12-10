import 'reflect-metadata';
import {
  BullJobQueue,
  LoggerFactory,
  QUEUE_NAMES,
  QueueProducer,
  SystemClock,
  WorkerRegistry,
} from '@app/core';
import { DatabaseClient } from '@app/database';
import { ClaudeClient, SignalExplainer } from '@app/llm';
import { NotificationWiring } from './jobs/notifications/notification-wiring.js';
import { CandleRepository } from '@app/market-data';
import { Redis } from 'ioredis';
import { loadWorkerConfig } from './config/worker-env.js';
import { AnalysisRepository } from './jobs/analysis/analysis.repository.js';
import { AnalysisService } from './jobs/analysis/analysis.service.js';
import { SignalTracker } from './jobs/analysis/signal-tracker.js';
import { BacktestRunRepository } from './jobs/backtest/backtest-run.repository.js';
import { BacktestRunService } from './jobs/backtest/backtest-run.service.js';
import { BillingWiring } from './jobs/billing/billing-wiring.js';
import { BILLING_SWEEP_JOB } from './jobs/billing/billing.worker.js';
import { ExplanationRepository } from './jobs/explanation/explanation.repository.js';
import { ExplanationService } from './jobs/explanation/explanation.service.js';
import { ExplanationScheduler } from './jobs/explanation/explanation.worker.js';
import { DispatchWiring } from './jobs/dispatch/dispatch-wiring.js';
import { DispatchScheduler, SignalListeners } from './jobs/dispatch/dispatch.worker.js';
import { ExecutionWiring } from './jobs/execution/execution-wiring.js';
import { createWorkers } from './jobs/index.js';
import { MONITOR_JOB } from './jobs/monitoring/monitoring.worker.js';
import { MonitoringWiring } from './jobs/monitoring/monitoring-wiring.js';
import { MarketDataWiring, QueueBackfillScheduler } from './jobs/market-data/market-data-wiring.js';
import { MARKET_POLL_JOB } from './jobs/market-data/market-data.worker.js';
import { HEARTBEAT_JOB } from './jobs/system/heartbeat.worker.js';
import { TradeManagementWiring } from './jobs/trade-management/trade-management-wiring.js';
import { TRADE_SYNC_JOB } from './jobs/trade-management/trade-management.worker.js';

/** Worker process entry: start enabled workers, schedule the heartbeat, stop gracefully. */
async function main(): Promise<void> {
  const config = loadWorkerConfig();
  const logger = LoggerFactory.create({ level: config.get('LOG_LEVEL'), name: 'worker' });
  // BullMQ workers need maxRetriesPerRequest: null (blocking commands).
  const connection = new Redis(config.get('REDIS_URL'), { maxRetriesPerRequest: null });

  const databaseUrl = config.get('DATABASE_URL');
  const prisma = databaseUrl === undefined ? null : DatabaseClient.create({ url: databaseUrl });
  if (prisma === null)
    logger.warn('DATABASE_URL not set: billing, backtest and analysis queues disabled');
  const billingSweeper =
    prisma === null
      ? undefined
      : BillingWiring.sweeper(config, logger, prisma, BillingWiring.gateway(config, logger));

  const marketDataQueue = new QueueProducer(QUEUE_NAMES.MARKET_DATA, connection);
  const marketData =
    prisma !== null && MarketDataWiring.isConfigured(config)
      ? {
          feed: MarketDataWiring.feed(config, logger, prisma, connection),
          scheduler: new QueueBackfillScheduler(marketDataQueue),
        }
      : undefined;
  if (marketData === undefined) {
    logger.warn(
      'DATABASE_URL, METAAPI_TOKEN or METAAPI_FEED_ACCOUNT_ID not set: market-data queue disabled',
    );
  }

  const clock = new SystemClock();
  const backtests =
    prisma === null
      ? undefined
      : new BacktestRunService(
          logger,
          clock,
          new BacktestRunRepository(prisma),
          new CandleRepository(prisma),
        );

  const apiKey = config.get('ANTHROPIC_API_KEY');
  const effort = config.get('ANTHROPIC_EFFORT');
  const explanations =
    prisma === null || apiKey === undefined
      ? undefined
      : new ExplanationService(
          logger,
          new ExplanationRepository(prisma),
          new SignalExplainer(
            new ClaudeClient({
              apiKey,
              model: config.get('ANTHROPIC_MODEL'),
              ...(effort === undefined ? {} : { effort }),
            }),
          ),
        );
  if (explanations === undefined) {
    logger.warn('DATABASE_URL or ANTHROPIC_API_KEY not set: signal explanations disabled');
  }
  const jobQueue = new BullJobQueue(connection);

  const analysisRepository = prisma === null ? null : new AnalysisRepository(prisma);
  const analysis =
    prisma === null || analysisRepository === null
      ? undefined
      : new AnalysisService(
          logger,
          analysisRepository,
          new CandleRepository(prisma),
          new SignalTracker(logger, analysisRepository),
          {
            listener: new SignalListeners([
              new DispatchScheduler(logger, jobQueue),
              ...(explanations === undefined ? [] : [new ExplanationScheduler(logger, jobQueue)]),
            ]),
          },
        );
  const brokerGateway = ExecutionWiring.gateway(config, logger);
  const execution =
    prisma === null || brokerGateway === null
      ? undefined
      : ExecutionWiring.trader(config, logger, clock, prisma, jobQueue, brokerGateway);
  if (execution === undefined) {
    logger.warn('DATABASE_URL or METAAPI_TOKEN not set: auto trading (execution queue) disabled');
  }
  const tradeManagement =
    prisma === null || brokerGateway === null
      ? undefined
      : TradeManagementWiring.manager(config, logger, clock, prisma, jobQueue, brokerGateway);
  const dispatch =
    prisma === null
      ? undefined
      : DispatchWiring.dispatcher(
          config,
          logger,
          clock,
          prisma,
          connection,
          jobQueue,
          execution === undefined ? null : ExecutionWiring.scheduler(prisma, jobQueue),
        );

  const monitoring = MonitoringWiring.monitor(config, logger, clock, connection, prisma, jobQueue);

  const registry = new WorkerRegistry(
    createWorkers({
      logger,
      clock,
      redis: connection,
      ...(backtests === undefined ? {} : { backtests }),
      ...(analysis === undefined ? {} : { analysis }),
      ...(explanations === undefined ? {} : { explanations }),
      ...(prisma === null
        ? {}
        : { notifications: NotificationWiring.sender(config, logger, clock, prisma) }),
      ...(dispatch === undefined ? {} : { dispatch }),
      ...(execution === undefined ? {} : { execution }),
      ...(tradeManagement === undefined ? {} : { tradeManagement }),
      ...(billingSweeper === undefined ? {} : { billingSweeper }),
      ...(marketData === undefined ? {} : { marketData }),
      monitor: monitoring.monitor,
    }),
    logger,
  );
  const started = registry.startAll(connection, config.get('WORKER_QUEUES'));

  const system = new QueueProducer(QUEUE_NAMES.SYSTEM, connection);
  if (started.includes(QUEUE_NAMES.SYSTEM)) {
    await system.schedule(
      'heartbeat',
      { every: config.get('HEARTBEAT_INTERVAL_MS') },
      { name: HEARTBEAT_JOB, data: {} },
    );
  }

  const billing = new QueueProducer(QUEUE_NAMES.BILLING, connection);
  if (started.includes(QUEUE_NAMES.BILLING)) {
    await billing.schedule(
      'billing-sweep',
      { every: config.get('BILLING_SWEEP_INTERVAL_MS') },
      { name: BILLING_SWEEP_JOB, data: {} },
    );
  }

  if (started.includes(QUEUE_NAMES.MARKET_DATA)) {
    await marketDataQueue.schedule(
      'market-data-poll',
      { every: config.get('MARKET_POLL_INTERVAL_MS') },
      { name: MARKET_POLL_JOB, data: {} },
    );
  }

  const tradeQueue = new QueueProducer(QUEUE_NAMES.TRADE_MANAGEMENT, connection);
  if (started.includes(QUEUE_NAMES.TRADE_MANAGEMENT)) {
    await tradeQueue.schedule(
      'trade-sync',
      { every: config.get('TRADE_SYNC_INTERVAL_MS') },
      { name: TRADE_SYNC_JOB, data: {} },
    );
  }

  const monitorQueue = new QueueProducer(QUEUE_NAMES.MONITORING, connection);
  if (started.includes(QUEUE_NAMES.MONITORING)) {
    await monitorQueue.schedule(
      'system-monitor',
      { every: config.get('MONITOR_INTERVAL_MS') },
      { name: MONITOR_JOB, data: {} },
    );
  }

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'shutting down');
    setTimeout(() => process.exit(1), 30_000).unref();
    void registry
      .stopAll()
      .then(() =>
        Promise.all([
          system.close(),
          billing.close(),
          marketDataQueue.close(),
          tradeQueue.close(),
          monitorQueue.close(),
          monitoring.close(),
          jobQueue.close(),
        ]),
      )
      .then(() => prisma?.$disconnect())
      .then(() => connection.quit())
      .then(() => process.exit(0));
  };
  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
}

main().catch((error: unknown) => {
  // eslint-disable-next-line no-console -- logger may not exist yet (bad config)
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
