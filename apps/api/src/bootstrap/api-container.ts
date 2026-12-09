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
  type IClock,
  type IMailer,
  type Logger,
} from '@app/core';
import type { PrismaClient } from '@app/database';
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
    container.registerInstance(SecretBox, new SecretBox(config.get('ENCRYPTION_KEY')));
    container.registerInstance('APP_VERSION', config.get('APP_VERSION'));
    container.registerInstance(ApiDocs, new ApiDocs(config.get('APP_VERSION')));
    if (deps.prisma !== undefined) container.registerInstance(API_TOKENS.Prisma, deps.prisma);
    if (deps.redis !== undefined) container.registerInstance(API_TOKENS.Redis, deps.redis);

    const checks = deps.healthChecks ?? ApiContainer.defaultChecks(deps);
    for (const check of checks) container.registerInstance(API_TOKENS.HealthChecks, check);
    return container;
  }

  private static defaultChecks(deps: ApiContainerDeps): IHealthCheck[] {
    const checks: IHealthCheck[] = [];
    if (deps.prisma !== undefined) checks.push(new DatabaseHealthCheck(deps.prisma));
    if (deps.redis !== undefined) checks.push(new RedisHealthCheck(deps.redis));
    return checks;
  }
}
