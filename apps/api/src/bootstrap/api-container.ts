import 'reflect-metadata';
import {
  createChildContainer,
  InMemoryEventBus,
  LogMailer,
  SecretBox,
  LoggerFactory,
  SystemClock,
  TOKENS,
  type DependencyContainer,
  BullJobQueue,
  BullQueueMonitor,
  MonitorStore,
  StaticQueueMonitor,
  type IQueueMonitor,
  NoJobQueue,
  type IClock,
  type IJobQueue,
  type IMailer,
  type IPaymentGateway,
  type Logger,
} from '@app/core';
import type { PrismaClient } from '@app/database';
import { MetaApiGateway, type IBrokerGateway } from '@app/broker-gateway';
import { TelegramChannel } from '@app/notifications';
import { NowPaymentsGateway } from '@app/payment-gateway';
import type { Redis } from 'ioredis';
import type { ApiConfig } from '../config/api-env.js';
import type { IHealthCheck } from '../modules/health/health-check.js';
import { DatabaseHealthCheck, RedisHealthCheck } from '../modules/health/dependency-checks.js';
import { ApiDocs } from '../openapi/openapi-registry.js';
import { API_TOKENS } from './tokens.js';

export interface ApiContainerDeps {
  config: ApiConfig;
  logger?: Logger;
  clock?: IClock;
  prisma?: PrismaClient;
  redis?: Redis;
  /** Defaults to `LogMailer` until a real email provider is chosen. */
  mailer?: IMailer;
  /** Defaults to NOWPayments when its keys are set; otherwise billing is unavailable. */
  paymentGateway?: IPaymentGateway;
  /** Defaults to BullMQ on `redis`; without Redis every enqueue fails. */
  jobQueue?: IJobQueue;
  /** Defaults to BullMQ on `redis`; without Redis the dashboard shows empty queues. */
  queueMonitor?: IQueueMonitor;
  /** Defaults to Redis when present; `null` = no monitoring data. */
  monitorStore?: MonitorStore | null;
  /** Test seam for the Telegram Bot API (used when TELEGRAM_BOT_TOKEN is set). */
  telegramFetch?: typeof fetch;
  /** Defaults to MetaApi when METAAPI_TOKEN is set; `null` turns broker connections off. */
  brokerGateway?: IBrokerGateway | null;
  /** Pause between provisioning retries (tests pass a no-op). */
  wait?: (ms: number) => Promise<void>;
  /** Overrides the default database/redis checks (tests). */
  healthChecks?: IHealthCheck[];
}

/** Registers infrastructure (config, logger, clock, DB, Redis, docs) in a fresh container. */
export class ApiContainer {
  static create(deps: ApiContainerDeps): DependencyContainer {
    const container = createChildContainer();
    const { config } = deps;
    const logger =
      deps.logger ?? LoggerFactory.create({ level: config.get('LOG_LEVEL'), name: 'api' });

    container.registerInstance(TOKENS.Config, config);
    container.registerInstance(TOKENS.Logger, logger);
    container.registerInstance(TOKENS.Clock, deps.clock ?? new SystemClock());
    container.registerInstance(TOKENS.EventBus, new InMemoryEventBus(logger));
    container.registerInstance(
      TOKENS.Mailer,
      deps.mailer ?? new LogMailer(logger, { logBodies: !config.isProduction }),
    );
    const gateway = deps.paymentGateway ?? ApiContainer.nowPayments(config, logger);
    if (gateway !== undefined) container.registerInstance(TOKENS.PaymentGateway, gateway);
    container.registerInstance(SecretBox, new SecretBox(config.get('ENCRYPTION_KEY')));
    container.registerInstance('APP_VERSION', config.get('APP_VERSION'));
    container.registerInstance(ApiDocs, new ApiDocs(config.get('APP_VERSION')));
    if (deps.prisma !== undefined) container.registerInstance(API_TOKENS.Prisma, deps.prisma);
    if (deps.redis !== undefined) container.registerInstance(API_TOKENS.Redis, deps.redis);
    container.registerInstance(
      TOKENS.JobQueue,
      deps.jobQueue ?? (deps.redis === undefined ? new NoJobQueue() : new BullJobQueue(deps.redis)),
    );
    container.registerInstance(
      TOKENS.QueueMonitor,
      deps.queueMonitor ??
        (deps.redis === undefined ? new StaticQueueMonitor() : new BullQueueMonitor(deps.redis)),
    );
    container.registerInstance(API_TOKENS.Monitor, {
      store:
        deps.monitorStore !== undefined
          ? deps.monitorStore
          : deps.redis === undefined
            ? null
            : new MonitorStore(deps.redis),
    });

    const botToken = config.get('TELEGRAM_BOT_TOKEN');
    container.registerInstance(API_TOKENS.Telegram, {
      channel:
        botToken === undefined
          ? null
          : new TelegramChannel(logger, {
              botToken,
              ...(deps.telegramFetch === undefined ? {} : { fetchFn: deps.telegramFetch }),
            }),
    });

    const metaApiToken = config.get('METAAPI_TOKEN');
    container.registerInstance(API_TOKENS.Broker, {
      gateway:
        deps.brokerGateway !== undefined
          ? deps.brokerGateway
          : metaApiToken === undefined
            ? null
            : new MetaApiGateway(logger, { token: metaApiToken }),
      wait: deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))),
    });

    const checks = deps.healthChecks ?? ApiContainer.defaultChecks(deps);
    for (const check of checks) container.registerInstance(API_TOKENS.HealthChecks, check);
    return container;
  }

  private static nowPayments(config: ApiConfig, logger: Logger): IPaymentGateway | undefined {
    const apiKey = config.get('NOWPAYMENTS_API_KEY');
    const ipnSecret = config.get('NOWPAYMENTS_IPN_SECRET');
    if (apiKey === undefined || ipnSecret === undefined) return undefined;
    return new NowPaymentsGateway(logger, {
      apiKey,
      ipnSecret,
      sandbox: config.get('NOWPAYMENTS_SANDBOX'),
    });
  }

  private static defaultChecks(deps: ApiContainerDeps): IHealthCheck[] {
    const checks: IHealthCheck[] = [];
    if (deps.prisma !== undefined) checks.push(new DatabaseHealthCheck(deps.prisma));
    if (deps.redis !== undefined) checks.push(new RedisHealthCheck(deps.redis));
    return checks;
  }
}
