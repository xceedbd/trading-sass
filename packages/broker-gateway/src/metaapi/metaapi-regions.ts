import type { Logger } from '@app/core';
import type { BrokerAccountStatus } from '../broker-gateway.js';
import { BrokerNotReadyError } from '../broker.errors.js';
import { MetaApiHttpClient, type MetaApiClientOptions } from './metaapi-http.client.js';

const REGION = /^[a-z0-9-]{2,32}$/;

export const accountPath = (providerAccountId: string): string =>
  `/users/current/accounts/${encodeURIComponent(providerAccountId)}`;

export interface RegionClients {
  /** Trading terminal (mt-client-api). */
  client: MetaApiHttpClient;
  /** Historical market data. */
  market: MetaApiHttpClient;
}

/**
 * Trading-terminal and market-data hosts live in the account's region, which
 * is looked up once per account (via `status`) and cached with its clients.
 */
export class MetaApiRegions {
  private readonly clients = new Map<string, RegionClients>();
  private readonly accountRegions = new Map<string, string>();

  constructor(
    private readonly logger: Logger,
    private readonly domain: string,
    private readonly token: string,
    private readonly options: MetaApiClientOptions,
    private readonly status: (providerAccountId: string) => Promise<BrokerAccountStatus>,
  ) {}

  async for(providerAccountId: string): Promise<RegionClients> {
    let region = this.accountRegions.get(providerAccountId);
    if (region === undefined) {
      const status = await this.status(providerAccountId);
      if (status.state !== 'DEPLOYED') throw new BrokerNotReadyError();
      region = status.region;
      if (!REGION.test(region)) {
        throw new BrokerNotReadyError(`Unsupported MetaApi region ${region}`);
      }
      this.accountRegions.set(providerAccountId, region);
    }
    let clients = this.clients.get(region);
    if (clients === undefined) {
      clients = {
        client: this.http(`https://mt-client-api-v1.${region}.${this.domain}`),
        market: this.http(`https://mt-market-data-client-api-v1.${region}.${this.domain}`),
      };
      this.clients.set(region, clients);
    }
    return clients;
  }

  forget(providerAccountId: string): void {
    this.accountRegions.delete(providerAccountId);
  }

  private http(baseUrl: string): MetaApiHttpClient {
    return new MetaApiHttpClient(this.logger, 'MetaApi', baseUrl, this.token, this.options);
  }
}
