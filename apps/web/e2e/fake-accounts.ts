import { demoAccount } from './fake-trades';

type Reply = [number, unknown];
type Account = ReturnType<typeof demoAccount>;

const ok = (data: unknown, status = 200, meta?: unknown): Reply => [
  status,
  meta === undefined ? { success: true, data } : { success: true, data, meta },
];
const fail = (status: number, code: string, message: string): Reply => [
  status,
  { success: false, error: { code, message, requestId: 'e2e' } },
];

/** The 2FA code the fake accepts. */
export const GOOD_CODE = '123456';

export const tradeRow = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  brokerAccountId: 'cmaccount00000000000demo1',
  signalId: null,
  symbolId: 'cmsymbol00000000000xauusd',
  symbol: 'XAUUSD',
  brokerSymbol: 'XAUUSDm',
  source: 'AUTO',
  direction: 'BUY',
  orderType: 'LIMIT',
  lot: '0.04',
  remainingLot: '0.04',
  requestedEntry: '2650.5',
  filledPrice: '2650.5',
  stopLoss: '2648',
  takeProfit: '2658',
  status: 'OPEN',
  profit: null,
  commission: null,
  swap: null,
  closePrice: null,
  breakevenAt: null,
  errorMessage: null,
  createdAt: '2026-12-09T10:00:00.000Z',
  openedAt: '2026-12-09T10:00:05.000Z',
  closedAt: null,
  ...over,
});

/**
 * Broker account management, risk settings and the trades list (F-039).
 * Shares the account list with `FakeTrades` (the ticket reads it too).
 */
export class FakeAccounts {
  /** Bodies sent to POST /broker-accounts (passwords included: fake only). */
  readonly connects: Record<string, unknown>[] = [];
  /** Answers for POST /broker-accounts in order; default: created and starting. */
  nextConnect: ('pending' | 'created')[] = [];
  trades: ReturnType<typeof tradeRow>[] = [];
  risk = {
    settings: {
      riskPercent: '1.00',
      dailyLossLimitPct: '3.00',
      maxOpenTrades: 3,
      autoTradeStyles: [] as string[],
      maxSpreadPoints: null as number | null,
    },
    today: null as Record<string, unknown> | null,
    autoTradingPaused: false,
  };

  constructor(private readonly accounts: () => Account[]) {}

  respond(method: string, path: string, body: unknown): Reply | null {
    if (path === '/broker-accounts' && method === 'POST') return this.connect(body);
    const match = /^\/broker-accounts\/([^/]+)(\/refresh|\/auto-trading)?$/.exec(path);
    if (match !== null) return this.account(method, match[1] ?? '', match[2], body);
    if (path === '/trades' && method === 'GET') {
      return ok(this.trades, 200, {
        page: 1,
        pageSize: 20,
        total: this.trades.length,
        totalPages: 1,
      });
    }
    if (path === '/risk' && method === 'GET') return ok(this.risk);
    if (path === '/risk/settings' && method === 'PUT') {
      this.risk.settings = { ...this.risk.settings, ...(body as typeof this.risk.settings) };
      return ok(this.risk);
    }
    return null;
  }

  private connect(body: unknown): Reply {
    const dto = body as { platform: string; server: string; login: string; label?: string };
    this.connects.push(body as Record<string, unknown>);
    const pending = this.nextConnect.shift() === 'pending';
    const existing = this.accounts().find((a) => a.login === dto.login);
    const account =
      existing ??
      demoAccount(`cmaccount000000000000new${String(this.connects.length)}`, {
        label: dto.label ?? null,
        platform: dto.platform,
        server: dto.server,
        login: dto.login,
        brokerName: null,
        balance: null,
        equity: null,
      });
    account.status = pending ? 'PENDING' : 'DEPLOYING';
    if (existing === undefined) this.accounts().push(account);
    return ok(account, pending ? 202 : 201);
  }

  private account(method: string, id: string, action: string | undefined, body: unknown): Reply {
    const list = this.accounts();
    const account = list.find((a) => a.id === id);
    if (account === undefined) return fail(404, 'NOT_FOUND', 'Account not found');
    if (action === '/refresh' && method === 'POST') {
      account.status = 'CONNECTED';
      return ok(account);
    }
    if (action === '/auto-trading' && method === 'PUT') {
      const dto = body as { enabled: boolean; code?: string };
      if (dto.enabled && dto.code !== GOOD_CODE) {
        return fail(400, 'INVALID_TWO_FACTOR_CODE', 'That two-factor code is not valid');
      }
      account.autoTradeEnabled = dto.enabled;
      return ok(account);
    }
    if (action === undefined && method === 'DELETE') {
      list.splice(list.indexOf(account), 1);
      return ok(null);
    }
    return fail(405, 'METHOD_NOT_ALLOWED', 'Not allowed');
  }
}
