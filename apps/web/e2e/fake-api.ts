import type { Page, Route } from '@playwright/test';
import { FakeNotifications } from './fake-notifications';
import { FakeSignals } from './fake-signals';
import { FakeAccounts, GOOD_CODE } from './fake-accounts';
import { FakeAdmin } from './fake-admin';
import { FakeEngine } from './fake-engine';
import { FakeTrades } from './fake-trades';

type Reply = [number, unknown];
const okReply = (data: unknown): Reply => [200, { success: true, data }];
const failReply = (status: number, code: string, message: string): Reply => [
  status,
  { success: false, error: { code, message, requestId: 'e2e' } },
];

/** Must match NEXT_PUBLIC_API_URL baked into the build (default below). */
export const API_URL = process.env['NEXT_PUBLIC_API_URL'] ?? 'http://localhost:4000/api/v1';

const PLAN = {
  id: 'plan_starter',
  code: 'STARTER',
  name: 'Starter',
  description: 'Follow up to 5 pairs',
  priceUsd: '49.00',
  intervalDays: 30,
  maxSymbols: 5,
  maxBrokerAccounts: 1,
  allowAutoTrading: true,
  allowedStyles: ['SCALP', 'DAY', 'SWING'],
  trialDays: 0,
  sortOrder: 1,
  isActive: true,
};

export interface FakeApiOptions {
  /** Checkout answers 503 like an API without NOWPayments keys. */
  paymentsUnavailable?: boolean;
  /** Start already signed in (refresh cookie valid) with this role. */
  signedInAs?: 'CUSTOMER' | 'ADMIN';
  /** The customer has an active plan with this many pairs (my-pairs page). */
  activePlanMaxSymbols?: number;
  /** VAPID key the settings endpoint returns (null: push not configured). */
  pushPublicKey?: string | null;
  /** The signed-in user already has two-factor authentication on. */
  twoFactorEnabled?: boolean;
}

interface FakeSymbol {
  id: string;
  name: string;
  description: string | null;
  assetClass: string;
  digits: number;
  pipSize: string;
  contractSize: string;
  feedSymbol: string;
  isActive: boolean;
  sortOrder: number;
  maps: Record<string, unknown>[];
}

/**
 * A small stateful stand-in for the API, enough for the sign-up and checkout
 * flow. Requests it receives are recorded for assertions.
 */
export class FakeApi {
  readonly requests: { method: string; path: string; body: unknown }[] = [];
  private signedIn: boolean;
  /** Two-factor state; changed by the fake `/auth/2fa/*` routes. */
  twoFactorEnabled: boolean;
  private invoice: Record<string, unknown> | null = null;
  private mySymbols: { symbolId: string; styles: string[] }[] = [];
  readonly notifications: FakeNotifications;
  readonly signals = new FakeSignals();
  readonly trades = new FakeTrades();
  readonly accounts = new FakeAccounts(() => this.trades.accounts);
  readonly admin = new FakeAdmin();
  readonly engine = new FakeEngine();
  private readonly symbols: FakeSymbol[] = [
    {
      id: 'sym_xau',
      name: 'XAUUSD',
      description: 'Gold vs US Dollar',
      assetClass: 'METAL',
      digits: 3,
      pipSize: '0.1',
      contractSize: '100',
      feedSymbol: 'XAUUSDm',
      isActive: true,
      sortOrder: 0,
      maps: [],
    },
    {
      id: 'sym_gbp',
      name: 'GBPUSD',
      description: 'Pound vs US Dollar',
      assetClass: 'FX',
      digits: 5,
      pipSize: '0.0001',
      contractSize: '100000',
      feedSymbol: 'GBPUSDm',
      isActive: true,
      sortOrder: 1,
      maps: [],
    },
  ];

  constructor(private readonly options: FakeApiOptions = {}) {
    this.signedIn = options.signedInAs !== undefined;
    this.twoFactorEnabled = options.twoFactorEnabled ?? false;
    this.notifications = new FakeNotifications(options.pushPublicKey ?? null);
  }

  async install(page: Page): Promise<void> {
    await page.route(`${API_URL}/**`, (route) => this.handle(route));
    await page.routeWebSocket(/\/api\/v1\/live\//, (ws) => {
      this.signals.onSocket(ws);
    });
  }

  private async handle(route: Route): Promise<void> {
    const request = route.request();
    const origin = request.headers()['origin'] ?? '*';
    const cors = {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const body: unknown = request.postDataJSON() ?? null;
    this.requests.push({ method: request.method(), path, body });
    const [status, payload] = this.respond(
      request.method(),
      path,
      body,
      request.headers(),
      url.searchParams,
    );
    await route.fulfill({
      status,
      headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  private respond(
    method: string,
    path: string,
    body: unknown,
    headers: Record<string, string>,
    query: URLSearchParams,
  ): [number, unknown] {
    const ok = (data: unknown, status = 200): [number, unknown] => [
      status,
      { success: true, data },
    ];
    const fail = (status: number, code: string, message: string): [number, unknown] => [
      status,
      { success: false, error: { code, message, requestId: 'e2e' } },
    ];
    const authed = headers['authorization'] === 'Bearer e2e-token';

    if (path === '/health') {
      return ok({ status: 'ok', version: 'e2e', time: '', uptimeSeconds: 1, checks: {} });
    }
    if (path === '/plans') return ok([PLAN]);
    if (path === '/symbols' && method === 'GET') return ok(this.symbols.filter((s) => s.isActive));
    if (path === '/plans/STARTER') return ok(PLAN);
    if (path === '/auth/refresh') {
      return this.signedIn ? ok(this.session()) : fail(401, 'INVALID_TOKEN', 'Please sign in');
    }
    if (path === '/auth/register' && method === 'POST') {
      this.signedIn = true;
      const email = (body as { email: string }).email;
      return ok(this.session(email), 201);
    }
    if (!authed) return fail(401, 'UNAUTHORIZED', 'Please sign in');

    const admin = this.symbolsAdmin(method, path, body);
    if (admin !== null) return admin;
    const engine = this.engine.respond(method, path, body);
    if (engine !== null) return engine;
    const adminPages = this.admin.respond(method, path, body, query);
    if (adminPages !== null) return adminPages;

    if (path === '/me/symbols') return this.mySymbolsResponse(method, body);
    const signals = this.signals.respond(method, path);
    if (signals !== null) return signals;
    const notifications = this.notifications.respond(method, path, body);
    if (notifications !== null) return notifications;
    const twoFactor = method === 'POST' ? this.twoFactor(path, body) : null;
    if (twoFactor !== null) return twoFactor;
    const accounts = this.accounts.respond(method, path, body);
    if (accounts !== null) return accounts;
    const trades = this.trades.respond(method, path, body);
    if (trades !== null) return trades;
    if (path === '/consents/eligibility') {
      return ok({ canSubscribe: true, reasons: [], missingConsents: [] });
    }
    if (path === '/billing/checkout' && method === 'POST') {
      if (this.options.paymentsUnavailable === true) {
        return fail(
          503,
          'PAYMENTS_UNAVAILABLE',
          'Payments are not available yet. Please try again later.',
        );
      }
      this.invoice = {
        id: 'inv_e2e_1',
        planId: PLAN.id,
        status: 'WAITING',
        amountUsd: PLAN.priceUsd,
        payCurrency: (body as { payCurrency: string }).payCurrency,
        paymentUrl: 'https://pay.example/inv_e2e_1',
        periodDays: 30,
        createdAt: '2026-12-09T12:00:00.000Z',
        paidAt: null,
      };
      return ok(this.invoice, 201);
    }
    if (path === '/billing/invoices/inv_e2e_1' && this.invoice !== null) return ok(this.invoice);
    if (path === '/billing/invoices') return ok(this.invoice === null ? [] : [this.invoice]);
    if (path === '/billing/subscription') return ok(null);
    return fail(404, 'NOT_FOUND', `No fake for ${method} ${path}`);
  }

  /** Admin symbol endpoints (role is checked by the page, not faked here). */
  private symbolsAdmin(method: string, path: string, body: unknown): [number, unknown] | null {
    const ok = (data: unknown, status = 200): [number, unknown] => [
      status,
      { success: true, data },
    ];
    if (path === '/symbols/admin' && method === 'GET') return ok(this.symbols);
    if (path === '/symbols' && method === 'POST') {
      const dto = body as Omit<FakeSymbol, 'id' | 'maps'>;
      const created: FakeSymbol = {
        ...dto,
        description: dto.description ?? null,
        isActive: true,
        id: `sym_${String(this.symbols.length + 1)}`,
        maps: [],
      };
      this.symbols.push(created);
      return ok(created, 201);
    }
    const mapMatch = /^\/symbols\/([^/]+)\/maps$/.exec(path);
    if (mapMatch !== null && method === 'PUT') {
      const symbol = this.symbols.find((s) => s.id === mapMatch[1]);
      if (symbol === undefined) return null;
      const map = {
        id: `map_${String(symbol.maps.length + 1)}`,
        symbolId: symbol.id,
        ...(body as object),
      };
      symbol.maps.push(map);
      return ok(map);
    }
    const idMatch = /^\/symbols\/([^/]+)$/.exec(path);
    if (idMatch !== null && method === 'DELETE') {
      const symbol = this.symbols.find((s) => s.id === idMatch[1]);
      if (symbol === undefined) return null;
      symbol.isActive = false;
      return ok(symbol);
    }
    return null;
  }

  /** GET/PUT /me/symbols with the plan from `activePlanMaxSymbols` (limit enforced). */
  private mySymbolsResponse(method: string, body: unknown): [number, unknown] {
    const max = this.options.activePlanMaxSymbols;
    if (method === 'PUT') {
      if (max === undefined) {
        return [402, { success: false, error: { code: 'PAYMENT_REQUIRED', message: 'No plan' } }];
      }
      const { symbols } = body as { symbols: { symbolId: string; styles: string[] }[] };
      if (symbols.length > max) {
        return [
          422,
          { success: false, error: { code: 'SYMBOL_LIMIT', message: 'Too many pairs' } },
        ];
      }
      this.mySymbols = symbols;
    }
    const plan =
      max === undefined
        ? null
        : { code: PLAN.code, name: PLAN.name, maxSymbols: max, allowedStyles: PLAN.allowedStyles };
    return [
      200,
      {
        success: true,
        data: {
          active: plan !== null,
          plan,
          mustChoose: false,
          symbols: this.mySymbols.map((s) => ({
            ...s,
            name: this.symbols.find((x) => x.id === s.symbolId)?.name ?? s.symbolId,
            activeStyles: s.styles,
            entitled: true,
          })),
        },
      },
    ];
  }

  private session(email = 'e2e@example.com') {
    return {
      accessToken: 'e2e-token',
      expiresIn: 900,
      user: {
        id: 'user_e2e',
        email,
        name: null,
        role: this.options.signedInAs ?? 'CUSTOMER',
        status: 'PENDING_VERIFICATION',
        emailVerified: false,
        twoFactorEnabled: this.twoFactorEnabled,
      },
    };
  }

  /** `/auth/2fa/*` (F-011): code `GOOD_CODE` is valid, password `correct-horse` for disabling. */
  private twoFactor(path: string, body: unknown): Reply | null {
    const dto = (body ?? {}) as { code?: string; password?: string };
    if (path === '/auth/2fa/setup') {
      return okReply({
        secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
        otpauthUrl:
          'otpauth://totp/TradingSaaS:e2e%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=TradingSaaS',
      });
    }
    if (path === '/auth/2fa/enable' || path === '/auth/2fa/disable') {
      if (dto.code !== GOOD_CODE) {
        return failReply(
          400,
          'INVALID_TWO_FACTOR_CODE',
          'That code is not valid. Try the newest one.',
        );
      }
      if (path === '/auth/2fa/disable' && dto.password !== 'correct-horse') {
        return failReply(400, 'INVALID_CREDENTIALS', 'Wrong password');
      }
      this.twoFactorEnabled = path === '/auth/2fa/enable';
      return okReply(this.session().user);
    }
    return null;
  }
}
