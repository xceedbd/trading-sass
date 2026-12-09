import { ExternalServiceError, type Logger } from '@app/core';
import type { Timeframe } from '@app/shared';
import { createHash } from 'node:crypto';
import type {
  BrokerAccountInfo,
  BrokerAccountState,
  BrokerAccountStatus,
  BrokerCandle,
  BrokerConnectionStatus,
  BrokerPrice,
  BrokerSymbolSpec,
  CandleQuery,
  IBrokerGateway,
  PlaceOrderRequest,
  PlaceOrderResult,
  ProvisionAccountRequest,
  ProvisionResult,
} from '../broker-gateway.js';
import { BrokerNotReadyError, BrokerSymbolNotFoundError } from '../broker.errors.js';
import { MetaApiHttpClient, type MetaApiClientOptions } from './metaapi-http.client.js';
import { METAAPI_TIMEFRAMES } from './metaapi-timeframes.js';
import { MetaApiOrders } from './metaapi-orders.js';
import {
  accountInformationSchema,
  accountSchema,
  candlesSchema,
  createAccountSchema,
  priceSchema,
  symbolSpecSchema,
  tradeResponseSchema,
} from './metaapi.schemas.js';

export interface MetaApiConfig {
  token: string;
  /** Override for tests or a different MetaApi domain. */
  domain?: string;
}

const ACCOUNT_STATES: ReadonlySet<string> = new Set<BrokerAccountState>([
  'CREATED',
  'DRAFT',
  'DEPLOYING',
  'DEPLOYED',
  'DEPLOY_FAILED',
  'UNDEPLOYING',
  'UNDEPLOYED',
  'UNDEPLOY_FAILED',
  'DELETING',
]);
const CONNECTION_STATUSES: ReadonlySet<string> = new Set<BrokerConnectionStatus>([
  'CONNECTED',
  'DISCONNECTED',
  'DISCONNECTED_FROM_BROKER',
]);
const REGION = /^[a-z0-9-]{2,32}$/;
const MAX_CANDLES = 1000;
const DEFAULT_RETRY_AFTER_SECONDS = 60;

/**
 * MetaApi.cloud over its REST APIs (CLAUDE.md §4.3). Provisioning lives on one
 * host; trading-terminal and market-data calls go to hosts in the account's
 * region, which is looked up once per account and cached.
 */
export class MetaApiGateway implements IBrokerGateway {
  readonly provider = 'METAAPI' as const;
  private readonly domain: string;
  private readonly provisioning: MetaApiHttpClient;
  private readonly regionClients = new Map<
    string,
    { client: MetaApiHttpClient; market: MetaApiHttpClient }
  >();
  private readonly accountRegions = new Map<string, string>();

  constructor(
    private readonly logger: Logger,
    private readonly config: MetaApiConfig,
    private readonly options: MetaApiClientOptions = {},
  ) {
    this.domain = config.domain ?? 'agiliumtrade.ai';
    this.provisioning = new MetaApiHttpClient(
      logger,
      'MetaApi',
      `https://mt-provisioning-api-v1.agiliumtrade.${this.domain}`,
      config.token,
      options,
    );
  }

  /**
   * POST is never retried by the HTTP layer; instead the provider's
   * `transaction-id` (derived from `requestId`) makes our own retries safe.
   */
  async provisionAccount(request: ProvisionAccountRequest): Promise<ProvisionResult> {
    const res = await this.provisioning.callWithStatus('POST', '/users/current/accounts', {
      headers: { 'transaction-id': MetaApiGateway.transactionId(request.requestId) },
      body: {
        name: request.name.slice(0, 64),
        server: request.server,
        login: request.login,
        password: request.password,
        platform: request.platform,
        magic: 0,
        manualTrades: false,
        type: 'cloud-g2',
        ...(request.region === undefined ? {} : { region: request.region }),
      },
    });
    if (res.status === 202) {
      const header = Number(res.headers.get('retry-after'));
      const retryAfterSeconds =
        Number.isFinite(header) && header > 0 ? header : DEFAULT_RETRY_AFTER_SECONDS;
      return { status: 'pending', retryAfterSeconds };
    }
    const created = createAccountSchema.parse(res.data);
    this.logger.info({ providerAccountId: created.id }, 'MetaApi account provisioned');
    return { status: 'created', providerAccountId: created.id };
  }

  async deployAccount(providerAccountId: string): Promise<void> {
    await this.provisioning.call(
      'POST',
      `${MetaApiGateway.accountPath(providerAccountId)}/deploy`,
      {
        retry: true, // idempotent: ignored when already deployed
      },
    );
  }

  async undeployAccount(providerAccountId: string): Promise<void> {
    await this.provisioning.call(
      'POST',
      `${MetaApiGateway.accountPath(providerAccountId)}/undeploy`,
      {
        retry: true,
      },
    );
  }

  async removeAccount(providerAccountId: string): Promise<void> {
    await this.provisioning.call('DELETE', MetaApiGateway.accountPath(providerAccountId));
    this.accountRegions.delete(providerAccountId);
  }

  async getAccountStatus(providerAccountId: string): Promise<BrokerAccountStatus> {
    const account = await this.provisioning.call(
      'GET',
      MetaApiGateway.accountPath(providerAccountId),
      {
        schema: accountSchema,
      },
    );
    const region = account.region ?? 'new-york';
    return {
      providerAccountId: account._id,
      state: ACCOUNT_STATES.has(account.state) ? (account.state as BrokerAccountState) : 'UNKNOWN',
      connectionStatus:
        account.connectionStatus !== undefined && CONNECTION_STATUSES.has(account.connectionStatus)
          ? (account.connectionStatus as BrokerConnectionStatus)
          : 'UNKNOWN',
      region,
    };
  }

  async getAccountInfo(providerAccountId: string): Promise<BrokerAccountInfo> {
    const { client } = await this.clientsFor(providerAccountId);
    const info = await client.call(
      'GET',
      `${MetaApiGateway.accountPath(providerAccountId)}/account-information`,
      { schema: accountInformationSchema },
    );
    return {
      broker: info.broker,
      server: info.server,
      currency: info.currency,
      balance: info.balance,
      equity: info.equity,
      margin: info.margin,
      freeMargin: info.freeMargin,
      leverage: info.leverage,
      tradeAllowed: info.tradeAllowed,
      type: info.type ?? null,
    };
  }

  async getCandles(
    providerAccountId: string,
    symbol: string,
    timeframe: Timeframe,
    query: CandleQuery = {},
  ): Promise<BrokerCandle[]> {
    const { market } = await this.clientsFor(providerAccountId);
    const path =
      `${MetaApiGateway.accountPath(providerAccountId)}/historical-market-data/symbols/` +
      `${encodeURIComponent(symbol)}/timeframes/${METAAPI_TIMEFRAMES[timeframe]}/candles`;
    const candles = await market.call('GET', path, {
      query: {
        startTime: query.before?.toISOString(),
        limit: Math.min(Math.max(query.limit ?? MAX_CANDLES, 1), MAX_CANDLES),
      },
      schema: candlesSchema,
    });
    return candles
      .map((c) => ({
        symbol: c.symbol,
        timeframe,
        time: new Date(c.time),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        tickVolume: c.tickVolume,
        spread: c.spread ?? null,
      }))
      .sort((a, b) => a.time.getTime() - b.time.getTime());
  }

  async getPrice(providerAccountId: string, symbol: string): Promise<BrokerPrice> {
    const { client } = await this.clientsFor(providerAccountId);
    const price = await client.call(
      'GET',
      `${MetaApiGateway.accountPath(providerAccountId)}/symbols/${encodeURIComponent(symbol)}/current-price`,
      { query: { keepSubscription: true }, schema: priceSchema },
    );
    return { symbol: price.symbol, bid: price.bid, ask: price.ask, time: new Date(price.time) };
  }

  async getSymbolSpec(providerAccountId: string, symbol: string): Promise<BrokerSymbolSpec> {
    const { client } = await this.clientsFor(providerAccountId);
    try {
      const spec = await client.call(
        'GET',
        `${MetaApiGateway.accountPath(providerAccountId)}/symbols/${encodeURIComponent(symbol)}/specification`,
        { schema: symbolSpecSchema },
      );
      return {
        symbol: spec.symbol,
        digits: spec.digits,
        tickSize: spec.tickSize,
        contractSize: spec.contractSize,
        minVolume: spec.minVolume,
        maxVolume: spec.maxVolume,
        volumeStep: spec.volumeStep,
        profitCurrency: spec.profitCurrency ?? null,
      };
    } catch (error) {
      if (error instanceof ExternalServiceError && error.upstreamStatus === 404) {
        throw new BrokerSymbolNotFoundError(symbol);
      }
      throw error;
    }
  }

  /** POST /trade, never retried here (see `MetaApiOrders` for the body and retcodes). */
  async placeOrder(providerAccountId: string, order: PlaceOrderRequest): Promise<PlaceOrderResult> {
    const body = MetaApiOrders.body(order);
    const { client } = await this.clientsFor(providerAccountId);
    const res = await client.call(
      'POST',
      `${MetaApiGateway.accountPath(providerAccountId)}/trade`,
      {
        retry: false,
        schema: tradeResponseSchema,
        body,
      },
    );
    if (!MetaApiOrders.accepted(res.numericCode)) {
      this.logger.warn(
        { providerAccountId, retcode: res.numericCode, code: res.stringCode },
        'MetaApi order rejected',
      );
    }
    return MetaApiOrders.result(res);
  }

  /** Region hosts for an account; the region comes from the provisioning API once. */
  private async clientsFor(providerAccountId: string) {
    let region = this.accountRegions.get(providerAccountId);
    if (region === undefined) {
      const status = await this.getAccountStatus(providerAccountId);
      if (status.state !== 'DEPLOYED') throw new BrokerNotReadyError();
      region = status.region;
      if (!REGION.test(region))
        throw new BrokerNotReadyError(`Unsupported MetaApi region ${region}`);
      this.accountRegions.set(providerAccountId, region);
    }
    let clients = this.regionClients.get(region);
    if (clients === undefined) {
      clients = {
        client: new MetaApiHttpClient(
          this.logger,
          'MetaApi',
          `https://mt-client-api-v1.${region}.${this.domain}`,
          this.config.token,
          this.options,
        ),
        market: new MetaApiHttpClient(
          this.logger,
          'MetaApi',
          `https://mt-market-data-client-api-v1.${region}.${this.domain}`,
          this.config.token,
          this.options,
        ),
      };
      this.regionClients.set(region, clients);
    }
    return clients;
  }

  private static accountPath(providerAccountId: string): string {
    return `/users/current/accounts/${encodeURIComponent(providerAccountId)}`;
  }

  /** MetaApi wants a 32-character id; the same requestId always gives the same one. */
  static transactionId(requestId: string): string {
    return createHash('sha256').update(`metaapi:${requestId}`).digest('hex').slice(0, 32);
  }
}
