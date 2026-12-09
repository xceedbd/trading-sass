import { RateLimitError } from '@app/core';
import type { RequestHandler } from 'express';
import { rateLimit, type Store } from 'express-rate-limit';
import type { Redis } from 'ioredis';
import { RedisStore, type RedisReply } from 'rate-limit-redis';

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
}
