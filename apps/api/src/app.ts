import {
  ErrorHandler,
  ModuleRegistry,
  TOKENS,
  type BaseModule,
  type DependencyContainer,
  type Logger,
} from '@app/core';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { IncomingMessage } from 'node:http';
import type { Redis } from 'ioredis';
import { pinoHttp } from 'pino-http';
import { API_TOKENS } from './bootstrap/tokens.js';
import type { ApiConfig } from './config/api-env.js';
import { notFoundHandler } from './http/not-found.js';
import { RateLimiterFactory } from './http/rate-limiter.js';
import { RequestContext } from './http/request-context.js';
import { RequestIdMiddleware } from './http/request-id.js';
import { ApiDocs } from './openapi/openapi-registry.js';

export const API_PREFIX = '/api/v1';

/** Request with the unparsed JSON body (for webhook signature checks). */
export interface RawBodyRequest extends IncomingMessage {
  rawBody?: string;
}

/** Builds the Express app: security, logging, rate limit, modules under /api/v1, errors. */
export class AppFactory {
  static create(container: DependencyContainer, modules: readonly BaseModule[]): Express {
    const config = container.resolve<ApiConfig>(TOKENS.Config);
    const logger = container.resolve<Logger>(TOKENS.Logger);
    const redis = container.isRegistered(API_TOKENS.Redis)
      ? container.resolve<Redis>(API_TOKENS.Redis)
      : undefined;

    const registry = new ModuleRegistry(modules);
    registry.registerAll(container);

    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', config.get('TRUST_PROXY'));

    app.use(RequestIdMiddleware.handler());
    app.use(
      pinoHttp({
        logger,
        genReqId: (_req, res) => String(res.locals['requestId']),
        autoLogging: { ignore: (req) => req.url.startsWith(`${API_PREFIX}/health`) },
      }),
    );
    app.use(helmet());
    app.use(
      cors({
        origin: config.get('CORS_ORIGINS'),
        credentials: true,
        exposedHeaders: [RequestIdMiddleware.header],
      }),
    );
    app.use(
      express.json({
        limit: '1mb',
        // Webhook signatures are checked against the exact bytes received.
        verify: (req, _res, buf) => {
          (req as RawBodyRequest).rawBody = buf.toString('utf8');
        },
      }),
    );
    app.use(cookieParser());
    app.use(RequestContext.middleware());
    app.use(
      API_PREFIX,
      RateLimiterFactory.create({
        windowMs: config.get('RATE_LIMIT_WINDOW_MS'),
        limit: config.get('RATE_LIMIT_MAX'),
        redis,
      }),
    );

    const docs = container.resolve(ApiDocs);
    app.get(`${API_PREFIX}/openapi.json`, (_req, res) => {
      res.json(docs.generate());
    });
    app.use(API_PREFIX, registry.buildRouter(container));

    app.use(notFoundHandler);
    app.use(new ErrorHandler(logger).middleware);
    return app;
  }
}
