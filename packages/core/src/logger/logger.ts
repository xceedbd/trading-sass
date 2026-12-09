import { pino, type DestinationStream, type Logger as PinoLogger } from 'pino';

export type Logger = PinoLogger;

const SECRET_KEYS = [
  'password',
  'passwordHash',
  'masterPassword',
  'investorPassword',
  'token',
  'accessToken',
  'refreshToken',
  'apiKey',
  'secret',
  'twoFactorSecret',
  'authorization',
  'cookie',
] as const;

/**
 * Paths pino replaces with `[REDACTED]` (CLAUDE.md §4.9). Covers top level,
 * one and two levels deep, and HTTP request headers.
 */
export const REDACT_PATHS: readonly string[] = [
  ...SECRET_KEYS,
  ...SECRET_KEYS.map((k) => `*.${k}`),
  ...SECRET_KEYS.map((k) => `*.*.${k}`),
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
];

export interface LoggerOptions {
  level?: string;
  name?: string;
  /** Extra fields added to every line (service, version...). */
  base?: Record<string, unknown>;
  /** Defaults to stdout. Tests pass an in-memory stream. */
  destination?: DestinationStream;
}

export class LoggerFactory {
  static readonly REDACTED = '[REDACTED]';

  static create(options: LoggerOptions = {}): Logger {
    const config = {
      level: options.level ?? 'info',
      redact: { paths: [...REDACT_PATHS], censor: LoggerFactory.REDACTED },
      timestamp: pino.stdTimeFunctions.isoTime,
      base: { ...(options.name === undefined ? {} : { name: options.name }), ...options.base },
    };
    return options.destination === undefined ? pino(config) : pino(config, options.destination);
  }

  /** Logger that discards everything (tests). */
  static silent(): Logger {
    return pino({ level: 'silent' });
  }
}
