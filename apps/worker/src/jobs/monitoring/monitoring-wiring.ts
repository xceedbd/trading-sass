import {
  BullQueueMonitor,
  MonitorStore,
  type IClock,
  type IJobQueue,
  type Logger,
} from '@app/core';
import type { PrismaClient } from '@app/database';
import { NotificationRepository, Notifier } from '@app/notifications';
import type { Redis } from 'ioredis';
import type { WorkerConfig } from '../../config/worker-env.js';
import { MarketDataWiring } from '../market-data/market-data-wiring.js';
import { MonitoringRepository } from './monitoring.repository.js';
import { SystemChecks } from './system-checks.js';
import { SystemMonitor } from './system-monitor.js';

/** Builds the system monitor (F-043) from the worker's config, Redis and database. */
export class MonitoringWiring {
  static monitor(
    config: WorkerConfig,
    logger: Logger,
    clock: IClock,
    redis: Redis,
    prisma: PrismaClient | null,
    jobs: IJobQueue,
  ): { monitor: SystemMonitor; close: () => Promise<void> } {
    const queues = new BullQueueMonitor(redis);
    const interval = config.get('MONITOR_INTERVAL_MS');
    const monitor = new SystemMonitor({
      logger,
      clock,
      store: new MonitorStore(redis),
      queues,
      checks: new SystemChecks({
        queueLagMs: config.get('QUEUE_LAG_ALERT_MS'),
        feedStaleMs: config.get('FEED_STALE_ALERT_MS'),
        failedOrders: config.get('FAILED_ORDERS_ALERT'),
        failedOrdersWindowMs: config.get('FAILED_ORDERS_WINDOW_MS'),
        heartbeatStaleMs: config.get('HEARTBEAT_INTERVAL_MS') * 3,
      }),
      repo: prisma === null ? null : new MonitoringRepository(prisma),
      notifier:
        prisma === null
          ? null
          : new Notifier(logger, clock, new NotificationRepository(prisma), jobs),
      feedConfigured: MarketDataWiring.isConfigured(config),
      failedOrdersWindowMs: config.get('FAILED_ORDERS_WINDOW_MS'),
      alertCooldownMs: config.get('ALERT_COOLDOWN_MS'),
      reportTtlSeconds: Math.ceil((interval * 5) / 1000),
      webBaseUrl: config.get('WEB_BASE_URL'),
    });
    return { monitor, close: () => queues.close() };
  }
}
