import type {
  BrokerAccountInfo,
  BrokerDeal,
  BrokerPendingOrder,
  BrokerPosition,
  BrokerPrice,
  BrokerSymbolSpec,
  IBrokerGateway,
  TradeActionResult,
} from '@app/broker-gateway';
import { BrokerTradeRejectedError } from '@app/broker-gateway';

interface SimAccount {
  balance: string;
  positions: BrokerPosition[];
  orders: BrokerPendingOrder[];
  deals: Map<string, BrokerDeal[]>;
}

/**
 * A small simulated MT terminal for trade-management tests: positions,
 * pending orders and deals per account; actions change that state and are
 * recorded. Unknown accounts throw (other test files' accounts are skipped).
 */
export class SimBroker implements IBrokerGateway {
  readonly provider = 'METAAPI' as const;
  readonly accounts = new Map<string, SimAccount>();
  readonly actions: string[] = [];
  price = { bid: '1.08400', ask: '1.08412' };
  /** Refuse this many partial closes with an MT error. */
  refusePartials = 0;
  /** Slows partial closes so concurrent sweeps overlap. */
  delayMs = 0;

  constructor(private readonly symbol: string) {}

  open(account: string, balance = '1000'): SimAccount {
    const a: SimAccount = { balance, positions: [], orders: [], deals: new Map() };
    this.accounts.set(account, a);
    return a;
  }

  /** Moves the market: every position's close price follows. */
  move(bid: string, ask: string): void {
    this.price = { bid, ask };
    for (const a of this.accounts.values()) {
      for (const p of a.positions) p.currentPrice = p.direction === 'BUY' ? bid : ask;
    }
  }

  private acc(account: string): SimAccount {
    const a = this.accounts.get(account);
    if (a === undefined) throw new Error(`unknown account ${account}`);
    return a;
  }

  getPositions(account: string): Promise<BrokerPosition[]> {
    return Promise.resolve(this.acc(account).positions.map((p) => ({ ...p })));
  }
  getOrders(account: string): Promise<BrokerPendingOrder[]> {
    return Promise.resolve(this.acc(account).orders.map((o) => ({ ...o })));
  }
  getDealsByPosition(account: string, positionId: string): Promise<BrokerDeal[]> {
    return Promise.resolve(this.acc(account).deals.get(positionId) ?? []);
  }
  async closePositionPartially(
    account: string,
    close: { positionId: string; volume: string },
  ): Promise<TradeActionResult> {
    this.actions.push(`close ${close.positionId} ${close.volume}`);
    if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));
    if (this.refusePartials > 0) {
      this.refusePartials -= 1;
      throw new BrokerTradeRejectedError(10018, 'TRADE_RETCODE_MARKET_CLOSED', 'Market closed');
    }
    const p = this.acc(account).positions.find((x) => x.id === close.positionId);
    if (p === undefined) throw new Error('no position');
    p.volume = (Number(p.volume) - Number(close.volume)).toFixed(2);
    return { retcode: 10009 };
  }
  modifyPosition(
    account: string,
    change: { positionId: string; stopLoss: string; takeProfit: string | null },
  ): Promise<TradeActionResult> {
    this.actions.push(`sl ${change.positionId} ${change.stopLoss} tp ${String(change.takeProfit)}`);
    const p = this.acc(account).positions.find((x) => x.id === change.positionId);
    if (p === undefined) return Promise.reject(new Error('no position'));
    p.stopLoss = change.stopLoss;
    return Promise.resolve({ retcode: 10009 });
  }
  cancelOrder(account: string, orderId: string): Promise<TradeActionResult> {
    this.actions.push(`cancel ${orderId}`);
    const a = this.acc(account);
    a.orders = a.orders.filter((o) => o.id !== orderId);
    return Promise.resolve({ retcode: 10009 });
  }
  getSymbolSpec(): Promise<BrokerSymbolSpec> {
    return Promise.resolve({
      symbol: this.symbol,
      digits: 5,
      tickSize: '0.00001',
      contractSize: '100000',
      minVolume: '0.01',
      maxVolume: '100',
      volumeStep: '0.01',
      profitCurrency: 'USD',
    });
  }
  getPrice(_account: string, symbol: string): Promise<BrokerPrice> {
    return Promise.resolve({ symbol, ...this.price, time: new Date('2026-12-09T12:00:00Z') });
  }
  getAccountInfo(account: string): Promise<BrokerAccountInfo> {
    return Promise.resolve({
      broker: 'Exness',
      server: 'Exness-MT5Trial8',
      currency: 'USD',
      balance: this.acc(account).balance,
      equity: this.acc(account).balance,
      margin: '0',
      freeMargin: this.acc(account).balance,
      leverage: 200,
      tradeAllowed: true,
      type: 'ACCOUNT_TRADE_MODE_DEMO',
    });
  }
  placeOrder(): Promise<never> {
    return Promise.reject(new Error('trade manager never opens orders'));
  }
  provisionAccount(): Promise<never> {
    return Promise.reject(new Error('unused'));
  }
  deployAccount(): Promise<never> {
    return Promise.reject(new Error('unused'));
  }
  undeployAccount(): Promise<never> {
    return Promise.reject(new Error('unused'));
  }
  removeAccount(): Promise<never> {
    return Promise.reject(new Error('unused'));
  }
  getAccountStatus(): Promise<never> {
    return Promise.reject(new Error('unused'));
  }
  getCandles(): Promise<never> {
    return Promise.reject(new Error('unused'));
  }
}
