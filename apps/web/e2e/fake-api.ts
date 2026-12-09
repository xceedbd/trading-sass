import type { Page, Route } from '@playwright/test';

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
}

/**
 * A small stateful stand-in for the API, enough for the sign-up and checkout
 * flow. Requests it receives are recorded for assertions.
 */
export class FakeApi {
  readonly requests: { method: string; path: string; body: unknown }[] = [];
  private signedIn = false;
  private invoice: Record<string, unknown> | null = null;

  constructor(private readonly options: FakeApiOptions = {}) {}

  async install(page: Page): Promise<void> {
    await page.route(`${API_URL}/**`, (route) => this.handle(route));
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
    const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, '');
    const body: unknown = request.postDataJSON() ?? null;
    this.requests.push({ method: request.method(), path, body });
    const [status, payload] = this.respond(request.method(), path, body, request.headers());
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

  private session(email = 'e2e@example.com') {
    return {
      accessToken: 'e2e-token',
      expiresIn: 900,
      user: {
        id: 'user_e2e',
        email,
        name: null,
        role: 'CUSTOMER',
        status: 'PENDING_VERIFICATION',
        emailVerified: false,
        twoFactorEnabled: false,
      },
    };
  }
}
