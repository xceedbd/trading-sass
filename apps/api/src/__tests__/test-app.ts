import 'reflect-metadata';
import {
  FixedClock,
  LoggerFactory,
  RecordingJobQueue,
  StaticQueueMonitor,
  type MonitorStore,
  type IQueueMonitor,
  RecordingMailer,
  type IJobQueue,
  type IMailer,
  type IPaymentGateway,
  type Logger,
} from '@app/core';
import type { IBrokerGateway } from '@app/broker-gateway';
import { DatabaseClient, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import type { Redis } from 'ioredis';
import { AppFactory } from '../app.js';
import { ApiContainer } from '../bootstrap/api-container.js';
import { loadApiConfig } from '../config/api-env.js';
import type { IHealthCheck } from '../modules/health/health-check.js';
import { createModules } from '../modules/index.js';

export const TEST_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: 'mysql://u:p@localhost:3306/db',
  REDIS_URL: 'redis://localhost:6379',
  CORS_ORIGINS: 'http://localhost:3000, https://app.example.com',
  APP_VERSION: '1.2.3',
  JWT_ACCESS_SECRET: 'test-access-secret-0123456789abcdef0123456789',
  AUTH_TOKEN_SECRET: 'test-token-secret-0123456789abcdef0123456789',
  AUTH_RATE_LIMIT_MAX: '1000',
  ENCRYPTION_KEY: '0123456789abcdef'.repeat(4),
};

export class FakeCheck implements IHealthCheck {
  constructor(
    readonly name: string,
    public healthy = true,
  ) {}
  check(): Promise<void> {
    return this.healthy ? Promise.resolve() : Promise.reject(new Error(`${this.name} down`));
  }
}

export interface TestAppOptions {
  env?: Record<string, string>;
  checks?: IHealthCheck[];
  clock?: FixedClock;
  /** Real database client (integration tests). By default a client that never connects. */
  prisma?: PrismaClient;
  redis?: Redis;
  mailer?: IMailer;
  paymentGateway?: IPaymentGateway;
  /** Defaults to a fresh RecordingJobQueue. */
  jobQueue?: IJobQueue;
  /** Defaults to an empty StaticQueueMonitor. */
  queueMonitor?: IQueueMonitor;
  /** Monitoring data (heartbeat + report); default: none. */
  monitorStore?: MonitorStore | null;
  telegramFetch?: typeof fetch;
  brokerGateway?: IBrokerGateway | null;
  /** Logger for tests that inspect log output (default: silent). */
  logger?: Logger;
}

/** Placeholder client: connects lazily, so tests that never query never need MySQL. */
let idlePrisma: PrismaClient | undefined;

export function buildTestApp(options: TestAppOptions = {}): Express {
  const config = loadApiConfig({ ...TEST_ENV, ...options.env });
  idlePrisma ??= DatabaseClient.create({ url: TEST_ENV.DATABASE_URL });
  const container = ApiContainer.create({
    config,
    logger: options.logger ?? LoggerFactory.silent(),
    clock: options.clock ?? new FixedClock('2026-12-09T12:00:00Z'),
    healthChecks: options.checks ?? [new FakeCheck('database'), new FakeCheck('redis')],
    prisma: options.prisma ?? idlePrisma,
    ...(options.redis === undefined ? {} : { redis: options.redis }),
    mailer: options.mailer ?? new RecordingMailer(),
    jobQueue: options.jobQueue ?? new RecordingJobQueue(),
    queueMonitor: options.queueMonitor ?? new StaticQueueMonitor(),
    monitorStore: options.monitorStore ?? null,
    ...(options.paymentGateway === undefined ? {} : { paymentGateway: options.paymentGateway }),
    ...(options.telegramFetch === undefined ? {} : { telegramFetch: options.telegramFetch }),
    brokerGateway: options.brokerGateway ?? null,
    wait: () => Promise.resolve(),
  });
  return AppFactory.create(container, createModules());
}
