import {
  BaseGateway,
  type AppError,
  type GatewayOptions,
  type GatewayResponse,
  type HttpMethod,
  type Logger,
  type RequestOptions,
} from '@app/core';
import { MetaApiErrorMapper } from './metaapi-error-mapper.js';

export type MetaApiClientOptions = Partial<
  Pick<GatewayOptions, 'fetchFn' | 'sleepFn' | 'clock' | 'timeoutMs' | 'retries'>
>;

/** One MetaApi host (provisioning, a region's client API or a region's market data API). */
export class MetaApiHttpClient extends BaseGateway {
  constructor(
    logger: Logger,
    name: string,
    baseUrl: string,
    token: string,
    options: MetaApiClientOptions,
  ) {
    super(logger, { name, baseUrl, defaultHeaders: { 'auth-token': token }, ...options });
  }

  call<T>(method: HttpMethod, path: string, options: RequestOptions<T> = {}): Promise<T> {
    return this.request(method, path, options);
  }

  callWithStatus<T>(
    method: HttpMethod,
    path: string,
    options: RequestOptions<T> = {},
  ): Promise<GatewayResponse<T>> {
    return this.requestResponse(method, path, options);
  }

  protected override mapErrorResponse(status: number, body: unknown): AppError | undefined {
    return MetaApiErrorMapper.map(status, body);
  }
}
