import 'reflect-metadata';
import { FixedClock, LoggerFactory } from '@app/core';
import type { Express } from 'express';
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

export function buildTestApp(
  options: { env?: Record<string, string>; checks?: IHealthCheck[]; clock?: FixedClock } = {},
): Express {
  const config = loadApiConfig({ ...TEST_ENV, ...options.env });
  const container = ApiContainer.create({
    config,
    logger: LoggerFactory.silent(),
    clock: options.clock ?? new FixedClock('2026-12-09T12:00:00Z'),
    healthChecks: options.checks ?? [new FakeCheck('database'), new FakeCheck('redis')],
  });
  return AppFactory.create(container, createModules());
}
