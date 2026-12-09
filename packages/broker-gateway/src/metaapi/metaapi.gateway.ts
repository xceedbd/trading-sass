import { ExternalServiceError, type Logger } from '@app/core';
import type { Timeframe } from '@app/shared';
import { createHash } from 'node:crypto';
import type {
  BrokerAccountInfo,
  BrokerAccountState,
  BrokerAccountStatus,
  BrokerCandle,
  BrokerConnectionStatus,
  BrokerDeal,
  BrokerPendingOrder,
  BrokerPosition,
  BrokerPrice,
  BrokerSymbolSpec,
  CandleQuery,
  IBrokerGateway,
  PlaceOrderRequest,
  PlaceOrderResult,
  ProvisionAccountRequest,
  ProvisionResult,
  TradeActionResult,
} from '../broker-gateway.js';
import { BrokerSymbolNotFoundError } from '../broker.errors.js';
import { MetaApiHttpClient, type MetaApiClientOptions } from './metaapi-http.client.js';
import { METAAPI_TIMEFRAMES } from './metaapi-timeframes.js';
import { MetaApiOrders } from './metaapi-orders.js';
import { accountPath, MetaApiRegions } from './metaapi-regions.js';
import { MetaApiTerminal } from './metaapi-terminal.js';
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
  private readonly regions: MetaApiRegions;
  private readonly terminal: MetaApiTerminal;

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
    this.regions = new MetaApiRegions(logger, this.domain, config.token, options, (id) =>
      this.getAccountStatus(id),
    );
    this.terminal = new MetaApiTerminal(logger, this.regions);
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
    this.regions.forget(providerAccountId);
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
    const { client } = await this.regions.for(providerAccountId);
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
    const { market } = await this.regions.for(providerAccountId);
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
    const { client } = await this.regions.for(providerAccountId);
    const price = await client.call(
      'GET',
      `${MetaApiGateway.accountPath(providerAccountId)}/symbols/${encodeURIComponent(symbol)}/current-price`,
      { query: { keepSubscription: true }, schema: priceSchema },
    );
    return { symbol: price.symbol, bid: price.bid, ask: price.ask, time: new Date(price.time) };
  }

  async getSymbolSpec(providerAccountId: string, symbol: string): Promise<BrokerSymbolSpec> {
    const { client } = await this.regions.for(providerAccountId);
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
    const { client } = await this.regions.for(providerAccountId);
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

  getPositions(providerAccountId: string): Promise<BrokerPosition[]> {
    return this.terminal.positions(providerAccountId);
  }

  getOrders(providerAccountId: string): Promise<BrokerPendingOrder[]> {
    return this.terminal.orders(providerAccountId);
  }

  getDealsByPosition(providerAccountId: string, positionId: string): Promise<BrokerDeal[]> {
    return this.terminal.dealsByPosition(providerAccountId, positionId);
  }

  modifyPosition(
    providerAccountId: string,
    change: { positionId: string; stopLoss: string; takeProfit: string | null },
  ): Promise<TradeActionResult> {
    return this.terminal.modifyPosition(providerAccountId, change);
  }

  closePositionPartially(
    providerAccountId: string,
    close: { positionId: string; volume: string },
  ): Promise<TradeActionResult> {
    return this.terminal.closePartially(providerAccountId, close);
  }

  cancelOrder(providerAccountId: string, orderId: string): Promise<TradeActionResult> {
    return this.terminal.cancelOrder(providerAccountId, orderId);
  }

  private static accountPath(providerAccountId: string): string {
    return accountPath(providerAccountId);
  }

  /** MetaApi wants a 32-character id; the same requestId always gives the same one. */
  static transactionId(requestId: string): string {
    return createHash('sha256').update(`metaapi:${requestId}`).digest('hex').slice(0, 32);
  }
}
