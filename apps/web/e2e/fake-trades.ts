type Reply = [number, unknown];

const ok = (data: unknown, status = 200): Reply => [status, { success: true, data }];
const fail = (status: number, code: string, message: string): Reply => [
  status,
  { success: false, error: { code, message, requestId: 'e2e' } },
];

/** Real ids are cuids (20-32 chars); the shared schema checks that. */
export const TICKET_SIGNAL_ID = 'cmsignal0000000000000001';
export const TICKET_SYMBOL_ID = 'cmsymbol00000000000xauusd';

export const demoAccount = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  label: 'Exness demo',
  platform: 'MT5',
  server: 'Exness-MT5Trial8',
  login: '12345678',
  brokerName: 'Exness',
  accessType: 'TRADING',
  isDemo: true,
  status: 'CONNECTED',
  currency: 'USD',
  leverage: 200,
  balance: '1000.00',
  equity: '1000.00',
  autoTradeEnabled: false,
  lastError: null,
  lastSyncedAt: null,
  createdAt: '2026-12-09T10:00:00.000Z',
  ...over,
});

/** `/broker-accounts` and `/trades/*` for the trade ticket (F-036). */
export class FakeTrades {
  accounts: ReturnType<typeof demoAccount>[] = [];
  /** Bodies of POST /trades, in order. */
  readonly placed: Record<string, unknown>[] = [];
  /** Next POST /trades answer; default: accepted as PENDING. */
  nextPlace: Reply | null = null;
  private readonly byKey = new Map<string, unknown>();

  respond(method: string, path: string, body: unknown): Reply | null {
    if (path === '/broker-accounts' && method === 'GET') return ok(this.accounts);
    if (path === '/trades/preview' && method === 'GET') {
      return ok({
        signalId: TICKET_SIGNAL_ID,
        brokerAccountId: this.accounts[0]?.id ?? '',
        symbolId: TICKET_SYMBOL_ID,
        symbol: 'XAUUSD',
        brokerSymbol: 'XAUUSDm',
        digits: 3,
        style: 'DAY',
        direction: 'BUY',
        orderType: 'LIMIT',
        entry: '2650.5',
        stopLoss: '2648',
        takeProfit: '2658',
        takeProfit1: '2655.5',
        lot: '0.04',
        lotUnavailable: null,
        riskPercent: '1.00',
        riskAmount: '10.00',
        balance: '1000.00',
        currency: 'USD',
        lotRules: { minLot: '0.01', maxLot: '200', lotStep: '0.01' },
        price: { bid: '2652.100', ask: '2652.350' },
      });
    }
    if (path === '/trades' && method === 'POST') {
      const ticket = body as Record<string, unknown> & { idempotencyKey: string };
      this.placed.push(ticket);
      const seen = this.byKey.get(ticket.idempotencyKey);
      if (seen !== undefined) return ok(seen);
      if (this.nextPlace !== null) {
        const reply = this.nextPlace;
        this.nextPlace = null;
        return reply;
      }
      const trade = {
        id: `trd_${String(this.placed.length)}`,
        brokerAccountId: ticket['brokerAccountId'],
        signalId: ticket['signalId'] ?? null,
        symbolId: ticket['symbolId'],
        symbol: 'XAUUSD',
        brokerSymbol: 'XAUUSDm',
        source: 'MANUAL',
        direction: ticket['direction'],
        orderType: ticket['orderType'],
        lot: ticket['lot'],
        remainingLot: ticket['lot'],
        requestedEntry: ticket['entry'],
        filledPrice: null,
        stopLoss: ticket['stopLoss'],
        takeProfit: ticket['takeProfit'],
        status: ticket['orderType'] === 'MARKET' ? 'OPEN' : 'PENDING',
        profit: null,
        commission: null,
        swap: null,
        closePrice: null,
        breakevenAt: null,
        errorMessage: null,
        createdAt: '2026-12-09T12:00:00.000Z',
        openedAt: null,
        closedAt: null,
      };
      this.byKey.set(ticket.idempotencyKey, trade);
      return ok(trade, 201);
    }
    return null;
  }

  static rejected(message: string): Reply {
    return fail(422, 'BROKER_TRADE_REJECTED', message);
  }
}
