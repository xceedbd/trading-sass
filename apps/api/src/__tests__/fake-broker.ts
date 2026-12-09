import type {
  BrokerAccountInfo,
  BrokerAccountStatus,
  BrokerPrice,
  BrokerSymbolSpec,
  IBrokerGateway,
  PlaceOrderRequest,
  PlaceOrderResult,
  ProvisionAccountRequest,
  ProvisionResult,
} from '@app/broker-gateway';
import { randomUUID } from 'node:crypto';

/** Stands in for MetaApi in API tests; scripted per test. */
export class FakeBroker implements IBrokerGateway {
  readonly provider = 'METAAPI' as const;
  readonly provisions: ProvisionAccountRequest[] = [];
  readonly removed: string[] = [];
  readonly deployed: string[] = [];
  readonly orders: { account: string; order: PlaceOrderRequest }[] = [];
  next: (ProvisionResult | Error)[] = [];
  /** Answers for `placeOrder`, in order; default: a market fill. */
  nextOrder: (PlaceOrderResult | Error)[] = [];
  status: BrokerAccountStatus['state'] = 'DEPLOYED';
  connection: BrokerAccountStatus['connectionStatus'] = 'CONNECTED';
  info: BrokerAccountInfo = {
    broker: 'Exness Technologies Ltd',
    server: 'Exness-MT5Trial8',
    currency: 'USD',
    balance: '1000',
    equity: '1012.5',
    margin: '0',
    freeMargin: '1012.5',
    leverage: 200,
    tradeAllowed: true,
    type: 'ACCOUNT_TRADE_MODE_DEMO',
  };
  /** Prices by broker symbol; a missing symbol rejects like an unknown one. */
  prices: Record<string, { bid: string; ask: string }> = {};
  specs: Record<string, BrokerSymbolSpec> = {};

  provisionAccount(req: ProvisionAccountRequest): Promise<ProvisionResult> {
    this.provisions.push(req);
    const next = this.next.shift() ?? {
      status: 'created',
      providerAccountId: `ma-${randomUUID()}`,
    };
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  }
  deployAccount(id: string): Promise<void> {
    this.deployed.push(id);
    return Promise.resolve();
  }
  undeployAccount(): Promise<void> {
    return Promise.resolve();
  }
  removeAccount(id: string): Promise<void> {
    this.removed.push(id);
    return Promise.resolve();
  }
  getAccountStatus(id: string): Promise<BrokerAccountStatus> {
    return Promise.resolve({
      providerAccountId: id,
      state: this.status,
      connectionStatus: this.connection,
      region: 'london',
    });
  }
  getAccountInfo(): Promise<BrokerAccountInfo> {
    return Promise.resolve(this.info);
  }
  getCandles(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  getPrice(_account: string, symbol: string): Promise<BrokerPrice> {
    const price = this.prices[symbol];
    if (price === undefined) return Promise.reject(new Error(`no price for ${symbol}`));
    return Promise.resolve({ symbol, ...price, time: new Date('2026-12-09T12:00:00Z') });
  }
  getSymbolSpec(_account: string, symbol: string): Promise<BrokerSymbolSpec> {
    const spec = this.specs[symbol];
    if (spec === undefined) return Promise.reject(new Error(`no spec for ${symbol}`));
    return Promise.resolve(spec);
  }
  placeOrder(account: string, order: PlaceOrderRequest): Promise<PlaceOrderResult> {
    this.orders.push({ account, order });
    const next = this.nextOrder.shift() ?? {
      retcode: 10009,
      orderId: String(1000 + this.orders.length),
      positionId: String(2000 + this.orders.length),
    };
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  }
  getPositions(): Promise<never> {
    return Promise.reject(new Error('not used in API tests'));
  }
  getOrders(): Promise<never> {
    return Promise.reject(new Error('not used in API tests'));
  }
  getDealsByPosition(): Promise<never> {
    return Promise.reject(new Error('not used in API tests'));
  }
  modifyPosition(): Promise<never> {
    return Promise.reject(new Error('not used in API tests'));
  }
  closePositionPartially(): Promise<never> {
    return Promise.reject(new Error('not used in API tests'));
  }
  cancelOrder(): Promise<never> {
    return Promise.reject(new Error('not used in API tests'));
  }
}
