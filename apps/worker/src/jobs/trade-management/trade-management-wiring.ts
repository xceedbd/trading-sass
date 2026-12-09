import type { IBrokerGateway } from '@app/broker-gateway';
import type { IClock, IJobQueue, Logger } from '@app/core';
import type { PrismaClient } from '@app/database';
import { NotificationRepository, Notifier } from '@app/notifications';
import { DailyLossGuard, RiskSettingsService, TradingRepository } from '@app/trading';
import type { WorkerConfig } from '../../config/worker-env.js';
import { PositionManager } from './position-manager.js';
import { TradeCloser } from './trade-closer.js';
import { TradeManagementRepository } from './trade-management.repository.js';
import { TradeManager } from './trade-manager.js';

/** Builds the trade manager (F-038) from the worker's database, queue and MetaApi gateway. */
export class TradeManagementWiring {
  static manager(
    config: WorkerConfig,
    logger: Logger,
    clock: IClock,
    prisma: PrismaClient,
    jobs: IJobQueue,
    gateway: IBrokerGateway,
  ): TradeManager {
    const repo = new TradeManagementRepository(prisma);
    const trading = new TradingRepository(prisma);
    return new TradeManager({
      logger,
      clock,
      repo,
      gateway,
      positions: new PositionManager({ logger, clock, repo, gateway }),
      closer: new TradeCloser({
        logger,
        clock,
        repo,
        riskSettings: new RiskSettingsService(trading),
        dailyLoss: new DailyLossGuard(trading, clock, config.get('FEED_SERVER_OFFSET_MINUTES')),
        notifier: new Notifier(logger, clock, new NotificationRepository(prisma), jobs),
        webBaseUrl: config.get('WEB_BASE_URL'),
      }),
    });
  }
}
