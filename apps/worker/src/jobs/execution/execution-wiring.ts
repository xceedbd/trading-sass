import { MetaApiGateway, type IBrokerGateway } from '@app/broker-gateway';
import { EntitlementService, UserSymbolRepository } from '@app/billing';
import type { IClock, IJobQueue, Logger } from '@app/core';
import type { PrismaClient } from '@app/database';
import { NotificationRepository, Notifier } from '@app/notifications';
import {
  DailyLossGuard,
  KillSwitch,
  OrderPlacer,
  RiskGate,
  RiskSettingsService,
  TradePlanner,
  TradeStore,
  TradingRepository,
} from '@app/trading';
import type { WorkerConfig } from '../../config/worker-env.js';
import { AutoTrader } from './auto-trader.js';
import { ExecutionRepository } from './execution.repository.js';
import { AutoTradeScheduler } from './execution.worker.js';

/** Builds auto trading (F-037) from the worker's database, queue and MetaApi token. */
export class ExecutionWiring {
  /** Customers' orders go through MetaApi; without a token auto trading is off. */
  static gateway(config: WorkerConfig, logger: Logger): IBrokerGateway | null {
    const token = config.get('METAAPI_TOKEN');
    return token === undefined ? null : new MetaApiGateway(logger, { token });
  }

  static trader(
    config: WorkerConfig,
    logger: Logger,
    clock: IClock,
    prisma: PrismaClient,
    jobs: IJobQueue,
    gateway: IBrokerGateway | null,
  ): AutoTrader {
    const trading = new TradingRepository(prisma);
    const trades = new TradeStore(prisma);
    return new AutoTrader({
      logger,
      clock,
      repo: new ExecutionRepository(prisma),
      entitlements: new EntitlementService(new UserSymbolRepository(prisma)),
      riskSettings: new RiskSettingsService(trading),
      riskGate: new RiskGate(
        new KillSwitch(logger, clock, trading),
        new DailyLossGuard(trading, clock, config.get('FEED_SERVER_OFFSET_MINUTES')),
      ),
      planner: new TradePlanner(),
      placer: new OrderPlacer(logger, clock, trades),
      trades,
      notifier: new Notifier(logger, clock, new NotificationRepository(prisma), jobs),
      gateway,
      allowLiveTrading: config.get('ALLOW_LIVE_TRADING'),
      webBaseUrl: config.get('WEB_BASE_URL'),
    });
  }

  static scheduler(prisma: PrismaClient, jobs: IJobQueue): AutoTradeScheduler {
    return new AutoTradeScheduler(new ExecutionRepository(prisma), jobs);
  }
}
