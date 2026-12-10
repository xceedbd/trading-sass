import { RateLimitError, TOKENS, type DependencyContainer } from '@app/core';
import type { RequestHandler } from 'express';
import { rateLimit, type Store } from 'express-rate-limit';
import type { Redis } from 'ioredis';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import { API_TOKENS } from '../bootstrap/tokens.js';
import type { ApiConfig } from '../config/api-env.js';

export interface RateLimiterOptions {
  windowMs: number;
  limit: number;
  /** Shared store across API instances; in-memory when omitted (tests, single instance). */
  redis?: Redis | undefined;
  prefix?: string;
}

/** Builds rate-limit middleware that answers with the standard 429 envelope. */
export class RateLimiterFactory {
  static create(options: RateLimiterOptions): RequestHandler {
    const store: Store | undefined =
      options.redis === undefined
        ? undefined
        : new RedisStore({
            prefix: options.prefix ?? 'rl:api:',
            sendCommand: (command: string, ...args: string[]) =>
              (options.redis as Redis).call(command, ...args) as Promise<RedisReply>,
          });
    return rateLimit({
      windowMs: options.windowMs,
      limit: options.limit,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      ...(store === undefined ? {} : { store }),
      handler: (_req, _res, next) => {
        next(new RateLimitError());
      },
    });
  }

  /**
   * The stricter per-IP limit for anything that checks a password or a 2FA
   * code (login, 2FA, broker credentials, turning on auto trading). Every
   * caller shares one counter (`rl:auth:`), so guesses can't be spread over
   * several endpoints.
   */
  static credentials(container: DependencyContainer): RequestHandler {
    const cached = credentialLimiters.get(container);
    if (cached !== undefined) return cached;
    const config = container.resolve<ApiConfig>(TOKENS.Config);
    const limiter = RateLimiterFactory.create({
      windowMs: config.get('AUTH_RATE_LIMIT_WINDOW_MS'),
      limit: config.get('AUTH_RATE_LIMIT_MAX'),
      redis: container.isRegistered(API_TOKENS.Redis)
        ? container.resolve<Redis>(API_TOKENS.Redis)
        : undefined,
      prefix: 'rl:auth:',
    });
    credentialLimiters.set(container, limiter);
    return limiter;
  }
}

/** One credential limiter per app, so the in-memory store is shared too. */
const credentialLimiters = new WeakMap<DependencyContainer, RequestHandler>();
