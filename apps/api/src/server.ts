import 'reflect-metadata';
import { TOKENS, type Logger } from '@app/core';
import { DatabaseClient } from '@app/database';
import { Redis } from 'ioredis';
import { AppFactory } from './app.js';
import { ApiContainer } from './bootstrap/api-container.js';
import { loadApiConfig } from './config/api-env.js';
import { LiveGateway, RedisLiveSubscriber } from './live/index.js';
import { AccessTokenService } from './modules/auth/index.js';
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

  // Live events (F-032): Socket.IO on the same port, fed by the worker over Redis.
  const live = new LiveGateway(
    logger,
    container.resolve(AccessTokenService),
    config.get('CORS_ORIGINS'),
  );
  live.attach(server);
  const liveSubscriber = new RedisLiveSubscriber(logger, redis.duplicate(), (message) => {
    live.deliver(message);
  });
  liveSubscriber.start().catch((error: unknown) => {
    logger.error({ err: error }, 'live channel subscription failed');
  });

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'shutting down');
    // Closing Socket.IO also closes the HTTP server it is attached to.
    void live.close().finally(() => {
      void Promise.allSettled([prisma.$disconnect(), liveSubscriber.stop(), redis.quit()]).then(
        () => process.exit(0),
      );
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
