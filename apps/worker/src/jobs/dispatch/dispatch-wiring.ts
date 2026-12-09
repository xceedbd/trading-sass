import type { IClock, IJobQueue, Logger } from '@app/core';
import { EntitlementService, UserSymbolRepository } from '@app/billing';
import type { PrismaClient } from '@app/database';
import { NotificationRepository, Notifier } from '@app/notifications';
import type { Redis } from 'ioredis';
import type { WorkerConfig } from '../../config/worker-env.js';
import { DispatchRepository } from './dispatch.repository.js';
import { RedisLivePublisher } from './redis-live-publisher.js';
import { SignalDispatcher, type IAutoTradeScheduler } from './signal-dispatcher.js';

/** Builds the signal dispatcher (F-032) from the worker's database, Redis and queue. */
export class DispatchWiring {
  static dispatcher(
    config: WorkerConfig,
    logger: Logger,
    clock: IClock,
    prisma: PrismaClient,
    redis: Redis,
    jobs: IJobQueue,
    autoTrades: IAutoTradeScheduler | null = null,
  ): SignalDispatcher {
    return new SignalDispatcher(
      logger,
      clock,
      new DispatchRepository(prisma),
      new EntitlementService(new UserSymbolRepository(prisma)),
      new Notifier(logger, clock, new NotificationRepository(prisma), jobs),
      new RedisLivePublisher(redis),
      config.get('WEB_BASE_URL'),
      autoTrades,
    );
  }
}
