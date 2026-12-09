import 'reflect-metadata';
import { TOKENS, type Logger } from '@app/core';
import { DatabaseClient } from '@app/database';
import { Redis } from 'ioredis';
import { AppFactory } from './app.js';
import { ApiContainer } from './bootstrap/api-container.js';
import { loadApiConfig } from './config/api-env.js';
import { createModules } from './modules/index.js';

/** Process entry point: wire dependencies, listen, shut down gracefully. */
function main(): void {
  const config = loadApiConfig();
  const prisma = DatabaseClient.create({ url: config.get('DATABASE_URL') });
  const redis = new Redis(config.get('REDIS_URL'), { maxRetriesPerRequest: 2, lazyConnect: false });
  const container = ApiContainer.create({ config, prisma, redis });
  const logger = container.resolve<Logger>(TOKENS.Logger);

  const app = AppFactory.create(container, createModules());
  const server = app.listen(config.get('API_PORT'), () => {
    logger.info({ port: config.get('API_PORT') }, 'API listening');
  });

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'shutting down');
    server.close(() => {
      void Promise.allSettled([prisma.$disconnect(), redis.quit()]).then(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
}

try {
  main();
} catch (error) {
  // eslint-disable-next-line no-console -- logger may not exist yet (bad config)
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
