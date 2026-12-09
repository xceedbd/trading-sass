import type { Timeframe } from '@app/shared';

export type BrokerPlatform = 'mt4' | 'mt5';

/** Everything needed to connect a customer's MT account. The password is never stored. */
export interface ProvisionAccountRequest {
  /**
   * Our stable id for this connection (BrokerAccount.id). Retrying with the same id
   * resumes the same provisioning instead of creating a second account.
   */
  requestId: string;
  name: string;
  server: string;
  login: string;
  password: string;
  platform: BrokerPlatform;
  /** Provider region, e.g. `london`; the provider picks one when omitted. */
  region?: string;
}

export type ProvisionResult =
  | { status: 'created'; providerAccountId: string }
  /** The provider is still detecting broker settings; call again with the same requestId. */
  | { status: 'pending'; retryAfterSeconds: number };

export type BrokerAccountState =
  | 'CREATED'
  | 'DRAFT'
  | 'DEPLOYING'
  | 'DEPLOYED'
  | 'DEPLOY_FAILED'
  | 'UNDEPLOYING'
  | 'UNDEPLOYED'
  | 'UNDEPLOY_FAILED'
  | 'DELETING'
  | 'UNKNOWN';

export type BrokerConnectionStatus =
  'CONNECTED' | 'DISCONNECTED' | 'DISCONNECTED_FROM_BROKER' | 'UNKNOWN';

export interface BrokerAccountStatus {
  providerAccountId: string;
  state: BrokerAccountState;
  connectionStatus: BrokerConnectionStatus;
  region: string;
}

/** Money values are decimal strings (CLAUDE.md §4.7). */
export interface BrokerAccountInfo {
  broker: string;
  server: string;
  currency: string;
  balance: string;
  equity: string;
  margin: string;
  freeMargin: string;
  leverage: number;
  tradeAllowed: boolean;
  /** `ACCOUNT_TRADE_MODE_DEMO` etc. as reported by the terminal. */
  type: string | null;
}

/** OHLC as decimal strings; `time` is the candle open time in UTC. */
export interface BrokerCandle {
  symbol: string;
  timeframe: Timeframe;
  time: Date;
  open: string;
  high: string;
  low: string;
  close: string;
  tickVolume: number;
  spread: number | null;
}

export interface BrokerPrice {
  symbol: string;
  bid: string;
  ask: string;
  time: Date;
}

/** Trading rules of one symbol on the customer's broker. Numbers as decimal strings. */
export interface BrokerSymbolSpec {
  symbol: string;
  digits: number;
  tickSize: string;
  contractSize: string;
  minVolume: string;
  maxVolume: string;
  volumeStep: string;
  /** Currency the profit is paid in (e.g. JPY for USDJPY); null when not reported. */
  profitCurrency: string | null;
}

export type BrokerOrderType = 'MARKET' | 'LIMIT' | 'STOP';

export interface PlaceOrderRequest {
  /**
   * Our id for the trade, stored on the MT order/position (at most 26 chars).
   * Lets a later sync find the position after an unclear response.
   */
  clientId: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  orderType: BrokerOrderType;
  volume: string;
  /** Required for LIMIT/STOP. */
  openPrice?: string;
  stopLoss: string;
  takeProfit: string;
}

export interface PlaceOrderResult {
  /** MT retcode: 10008 placed, 10009 done, 10010 partially done. */
  retcode: number;
  orderId: string | null;
  positionId: string | null;
}

/** An open MT position. Prices and volume as decimal strings. */
export interface BrokerPosition {
  id: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  volume: string;
  openPrice: string;
  /** Price the position would close at now (bid for a buy, ask for a sell). */
  currentPrice: string;
  stopLoss: string | null;
  takeProfit: string | null;
  /** Our trade id when the position came from one of our orders. */
  clientId: string | null;
  openedAt: Date;
}

/** A pending (not yet filled) MT order. */
export interface BrokerPendingOrder {
  id: string;
  symbol: string;
  clientId: string | null;
}

export type BrokerDealEntry = 'IN' | 'OUT' | 'INOUT' | 'OUT_BY' | 'OTHER';
export type BrokerDealReason = 'SL' | 'TP' | 'STOP_OUT' | 'OTHER';

/** One executed deal of a position (an open, a partial close or the final close). */
export interface BrokerDeal {
  id: string;
  entry: BrokerDealEntry;
  price: string;
  volume: string;
  profit: string;
  commission: string;
  swap: string;
  time: Date;
  /** Why the deal happened; null when the provider does not say. */
  reason: BrokerDealReason | null;
}

/** Result of a position/order action (MT retcode: 10009 done etc.). */
export interface TradeActionResult {
  retcode: number;
}

export interface CandleQuery {
  /** Load candles that opened at or before this time (newest first window). Latest when omitted. */
  before?: Date;
  /** At most 1000. */
  limit?: number;
}

/**
 * Connection to customers' MT4/MT5 accounts and to market data (CLAUDE.md §4.3).
 * The live implementation is `MetaApiGateway`; tests use fakes.
 */
export interface IBrokerGateway {
  readonly provider: 'METAAPI';
  provisionAccount(request: ProvisionAccountRequest): Promise<ProvisionResult>;
  deployAccount(providerAccountId: string): Promise<void>;
  undeployAccount(providerAccountId: string): Promise<void>;
  removeAccount(providerAccountId: string): Promise<void>;
  getAccountStatus(providerAccountId: string): Promise<BrokerAccountStatus>;
  getAccountInfo(providerAccountId: string): Promise<BrokerAccountInfo>;
  /** Oldest first. */
  getCandles(
    providerAccountId: string,
    symbol: string,
    timeframe: Timeframe,
    query?: CandleQuery,
  ): Promise<BrokerCandle[]>;
  getPrice(providerAccountId: string, symbol: string): Promise<BrokerPrice>;
  getSymbolSpec(providerAccountId: string, symbol: string): Promise<BrokerSymbolSpec>;
  /**
   * Sends one order. Never retried automatically (a retry could open a second
   * trade); throws `BrokerTradeRejectedError` when the terminal refuses it.
   */
  placeOrder(providerAccountId: string, order: PlaceOrderRequest): Promise<PlaceOrderResult>;
  /** Open positions of the account. */
  getPositions(providerAccountId: string): Promise<BrokerPosition[]>;
  /** Pending orders of the account. */
  getOrders(providerAccountId: string): Promise<BrokerPendingOrder[]>;
  /** Deals of one position, oldest first (empty when the position is unknown). */
  getDealsByPosition(providerAccountId: string, positionId: string): Promise<BrokerDeal[]>;
  /** Sets a position's SL/TP (repeating it is harmless). Throws `BrokerTradeRejectedError`. */
  modifyPosition(
    providerAccountId: string,
    change: { positionId: string; stopLoss: string; takeProfit: string | null },
  ): Promise<TradeActionResult>;
  /**
   * Closes `volume` lots of a position. Never retried automatically (a retry
   * could close twice); throws `BrokerTradeRejectedError`.
   */
  closePositionPartially(
    providerAccountId: string,
    close: { positionId: string; volume: string },
  ): Promise<TradeActionResult>;
  /** Cancels a pending order. Throws `BrokerTradeRejectedError`. */
  cancelOrder(providerAccountId: string, orderId: string): Promise<TradeActionResult>;
}
