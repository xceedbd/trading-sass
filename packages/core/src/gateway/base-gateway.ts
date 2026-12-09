import type { z } from 'zod';
import { AppError, ExternalServiceError } from '../errors/index.js';
import type { Logger } from '../logger/index.js';
import type { IClock } from '../time/index.js';
import { CircuitBreaker, type CircuitBreakerOptions } from './circuit-breaker.js';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface GatewayOptions {
  /** Service name for logs and errors, e.g. `NOWPayments`. */
  name: string;
  baseUrl: string;
  timeoutMs?: number;
  /** Extra attempts after the first one, for retryable requests. */
  retries?: number;
  retryDelayMs?: number;
  defaultHeaders?: Record<string, string>;
  circuitBreaker?: CircuitBreakerOptions;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  clock?: IClock;
}

export interface RequestOptions<T> {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>;
  /** Validate the JSON response. Strongly recommended for external data. */
  schema?: z.ZodType<T>;
  /**
   * Retry on network errors, timeouts, 429 and 5xx. Default: true for
   * GET/PUT/DELETE, false for POST/PATCH so orders/payments are never sent twice.
   */
  retry?: boolean;
}

/** A response with its HTTP status and headers (for APIs that answer 202 + Retry-After). */
export interface GatewayResponse<T> {
  status: number;
  headers: Headers;
  data: T;
}

const RETRY_BY_DEFAULT: ReadonlySet<HttpMethod> = new Set(['GET', 'PUT', 'DELETE']);

class RetryableError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/**
 * Base for HTTP clients to external services: timeout, retry with
 * exponential backoff, circuit breaker and typed responses. Never logs
 * request or response bodies (they can contain credentials).
 */
export abstract class BaseGateway {
  protected readonly name: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly retryDelayMs: number;
  private readonly defaultHeaders: Record<string, string>;
  private readonly breaker: CircuitBreaker;
  private readonly fetchFn: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;

  protected constructor(
    protected readonly logger: Logger,
    options: GatewayOptions,
  ) {
    this.name = options.name;
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.retries = options.retries ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 300;
    this.defaultHeaders = { accept: 'application/json', ...options.defaultHeaders };
    this.breaker = new CircuitBreaker(
      options.circuitBreaker ?? { failureThreshold: 5, resetTimeoutMs: 30_000 },
      options.clock,
    );
    this.fetchFn = options.fetchFn ?? fetch;
    this.sleepFn = options.sleepFn ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  protected get circuitState(): string {
    return this.breaker.currentState;
  }

  protected async request<T = unknown>(
    method: HttpMethod,
    path: string,
    options: RequestOptions<T> = {},
  ): Promise<T> {
    return (await this.requestResponse(method, path, options)).data;
  }

  /**
   * Turns a 4xx error body into a domain error (e.g. "wrong broker password").
   * Return undefined to fall back to `ExternalServiceError`. The body is never logged.
   */
  protected mapErrorResponse(_status: number, _body: unknown): AppError | undefined {
    return undefined;
  }

  /** Like `request`, but also returns the status and headers. */
  protected async requestResponse<T = unknown>(
    method: HttpMethod,
    path: string,
    options: RequestOptions<T> = {},
  ): Promise<GatewayResponse<T>> {
    if (!this.breaker.canRequest()) {
      throw new ExternalServiceError(this.name, 'circuit open, service temporarily unavailable');
    }
    const canRetry = options.retry ?? RETRY_BY_DEFAULT.has(method);
    const maxAttempts = canRetry ? this.retries + 1 : 1;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const result = await this.send(method, path, options);
        this.breaker.recordSuccess();
        return result;
      } catch (error) {
        lastError = error;
        if (!(error instanceof RetryableError)) {
          // Client errors (4xx, or a domain error mapped from one) say nothing about service health.
          const clientError =
            error instanceof ExternalServiceError
              ? (error.upstreamStatus ?? 500) < 500
              : error instanceof AppError && error.statusCode < 500;
          if (!clientError) this.breaker.recordFailure();
          throw error;
        }
        this.logger.warn(
          { service: this.name, method, path, attempt, status: error.status },
          'external call failed',
        );
        if (attempt < maxAttempts) await this.sleepFn(this.retryDelayMs * 2 ** (attempt - 1));
      }
    }

    this.breaker.recordFailure();
    const status = lastError instanceof RetryableError ? lastError.status : undefined;
    const message = lastError instanceof Error ? lastError.message : 'request failed';
    throw new ExternalServiceError(this.name, message, status, lastError);
  }

  private async send<T>(
    method: HttpMethod,
    path: string,
    options: RequestOptions<T>,
  ): Promise<GatewayResponse<T>> {
    const url = this.buildUrl(path, options.query);
    const headers: Record<string, string> = { ...this.defaultHeaders, ...options.headers };
    const init: RequestInit = { method, headers, signal: AbortSignal.timeout(this.timeoutMs) };
    if (options.body !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await this.fetchFn(url, init);
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === 'TimeoutError';
      throw new RetryableError(isTimeout ? 'timeout' : 'network error');
    }

    if (response.status === 429 || response.status >= 500) {
      throw new RetryableError(`HTTP ${String(response.status)}`, response.status);
    }
    if (!response.ok) {
      const mapped = this.mapErrorResponse(response.status, await BaseGateway.readBody(response));
      if (mapped !== undefined) throw mapped;
      throw new ExternalServiceError(this.name, `HTTP ${String(response.status)}`, response.status);
    }
    const meta = { status: response.status, headers: response.headers };
    if (response.status === 204) return { ...meta, data: undefined as T };

    const text = await response.text();
    let json: unknown;
    try {
      json = text === '' ? undefined : JSON.parse(text);
    } catch {
      throw new ExternalServiceError(this.name, 'invalid JSON response', response.status);
    }
    if (options.schema === undefined) return { ...meta, data: json as T };
    const parsed = options.schema.safeParse(json);
    if (!parsed.success) {
      throw new ExternalServiceError(
        this.name,
        'unexpected response shape',
        response.status,
        parsed.error,
      );
    }
    return { ...meta, data: parsed.data };
  }

  private static async readBody(response: Response): Promise<unknown> {
    try {
      const text = await response.text();
      return text === '' ? undefined : (JSON.parse(text) as unknown);
    } catch {
      return undefined;
    }
  }

  private buildUrl(path: string, query?: RequestOptions<unknown>['query']): string {
    const url = new URL(`${this.baseUrl}/${path.replace(/^\/+/, '')}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return url.toString();
  }
}
