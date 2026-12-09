import type { ApiErrorBody, ApiResponse, Paginated, PaginationMeta } from '@app/shared';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Error thrown for any non-success API response, carrying the server's error envelope. */
export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  fetchFn?: typeof fetch;
  /** Returns the current access token (kept in memory by `SessionManager`). */
  getAccessToken?: () => string | null;
  /**
   * Called once when a request answers 401; resolves true when a new access
   * token was obtained, and the request is then retried once.
   */
  refreshSession?: () => Promise<boolean>;
}

interface RequestOptions {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  signal?: AbortSignal;
  /** Do not try a token refresh on 401 (auth endpoints themselves). */
  skipRefresh?: boolean;
}

/**
 * Base class for every API client in the web app (CLAUDE.md §4.14). Feature
 * clients extend it: `class SignalsApi extends ApiClient { list() {...} }`.
 * Mobile apps can reuse the same classes later.
 */
export abstract class ApiClient {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly getAccessToken: () => string | null;
  private readonly refreshSession: (() => Promise<boolean>) | undefined;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.getAccessToken = options.getAccessToken ?? (() => null);
    this.refreshSession = options.refreshSession;
  }

  protected get<T>(path: string, options: Omit<RequestOptions, 'body'> = {}): Promise<T> {
    return this.request('GET', path, options).then((r) => r.data as T);
  }

  protected post<T>(path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
    return this.request('POST', path, { ...options, body }).then((r) => r.data as T);
  }

  protected put<T>(path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
    return this.request('PUT', path, { ...options, body }).then((r) => r.data as T);
  }

  protected patch<T>(path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
    return this.request('PATCH', path, { ...options, body }).then((r) => r.data as T);
  }

  protected delete<T>(path: string, options: RequestOptions = {}): Promise<T> {
    return this.request('DELETE', path, options).then((r) => r.data as T);
  }

  protected async getPage<T>(
    path: string,
    options: Omit<RequestOptions, 'body'> = {},
  ): Promise<Paginated<T>> {
    const response = await this.request('GET', path, options);
    const items = response.data as T[];
    const meta: PaginationMeta = response.meta ?? {
      page: 1,
      pageSize: items.length,
      total: items.length,
      totalPages: 1,
    };
    return { items, meta };
  }

  /** Typed by the protected helpers; the server's envelope is trusted for shape. */
  private async request(
    method: HttpMethod,
    path: string,
    options: RequestOptions,
  ): Promise<{ data: unknown; meta?: PaginationMeta }> {
    try {
      return await this.send(method, path, options);
    } catch (error) {
      const canRefresh =
        error instanceof ApiClientError &&
        error.isUnauthorized &&
        options.skipRefresh !== true &&
        this.refreshSession !== undefined;
      if (!canRefresh || !(await this.refreshSession())) throw error;
      return this.send(method, path, options);
    }
  }

  private async send(
    method: HttpMethod,
    path: string,
    options: RequestOptions,
  ): Promise<{ data: unknown; meta?: PaginationMeta }> {
    const url = new URL(`${this.baseUrl}/${path.replace(/^\/+/, '')}`);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const headers: Record<string, string> = { accept: 'application/json' };
    const token = this.getAccessToken();
    if (token !== null) headers['authorization'] = `Bearer ${token}`;
    const init: RequestInit = { method, headers, credentials: 'include' };
    if (options.signal !== undefined) init.signal = options.signal;
    if (options.body !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await this.fetchFn(url, init);
    } catch {
      throw new ApiClientError(
        0,
        'NETWORK_ERROR',
        'Cannot reach the server. Check your connection.',
      );
    }

    const payload = await ApiClient.readJson(response);
    if (payload === undefined) {
      if (response.ok) return { data: undefined };
      throw new ApiClientError(
        response.status,
        'HTTP_ERROR',
        `Request failed (${String(response.status)})`,
      );
    }
    const body = payload as ApiResponse<unknown>;
    if (!response.ok || !body.success) {
      const error = (body as ApiErrorBody).error as ApiErrorBody['error'] | undefined;
      throw new ApiClientError(
        response.status,
        error?.code ?? 'HTTP_ERROR',
        error?.message ?? `Request failed (${String(response.status)})`,
        error?.details,
        error?.requestId,
      );
    }
    return body.meta === undefined ? { data: body.data } : { data: body.data, meta: body.meta };
  }

  private static async readJson(response: Response): Promise<unknown> {
    if (response.status === 204) return undefined;
    const text = await response.text();
    if (text === '') return undefined;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new ApiClientError(
        response.status,
        'INVALID_RESPONSE',
        'Unexpected response from server',
      );
    }
  }
}
