type Reply = [number, unknown];

const ok = (data: unknown, meta?: unknown): Reply => [
  200,
  meta === undefined ? { success: true, data } : { success: true, data, meta },
];
const fail = (status: number, code: string, message: string): Reply => [
  status,
  { success: false, error: { code, message, requestId: 'e2e' } },
];

/** Real ids are cuids (20-32 chars); the shared id schema checks that. */
export const adminUser = (id: string, email: string, over: Record<string, unknown> = {}) => ({
  id,
  email,
  name: 'Test Customer',
  role: 'CUSTOMER',
  status: 'ACTIVE',
  emailVerified: true,
  twoFactorEnabled: false,
  country: 'BD',
  createdAt: '2026-12-01T10:00:00.000Z',
  lastLoginAt: null,
  subscription: {
    status: 'ACTIVE',
    planCode: 'STARTER',
    planName: 'Starter',
    currentPeriodEnd: '2026-12-31T10:00:00.000Z',
  },
  brokerAccounts: 1,
  autoTradingAccounts: 1,
  openTrades: 2,
  ...over,
});

const AUDIT = [
  {
    id: 'cmaudit0000000000000000001',
    action: 'KILL_SWITCH_ON',
    entity: 'AppSetting',
    entityId: 'AUTO_TRADING_KILL_SWITCH',
    actor: { id: 'user_e2e', email: 'e2e@example.com' },
    ip: '203.0.113.7',
    meta: { reason: 'Broker outage' },
    createdAt: '2026-12-09T11:00:00.000Z',
  },
  {
    id: 'cmaudit0000000000000000002',
    action: 'LOGIN',
    entity: 'User',
    entityId: 'cmuser00000000000000alice',
    actor: { id: 'cmuser00000000000000alice', email: 'alice@example.com' },
    ip: '198.51.100.4',
    meta: { userAgent: 'Firefox', twoFactor: true },
    createdAt: '2026-12-09T10:00:00.000Z',
  },
];

const QUEUES = ['analysis', 'execution', 'notifications'];

/** `/admin/overview`, `/admin/users*` and `/admin/queues/*` for the admin pages (F-040). */
export class FakeAdmin {
  users = [
    adminUser('cmuser00000000000000alice', 'alice@example.com'),
    adminUser('cmuser0000000000000000bob', 'bob@example.com', {
      subscription: null,
      brokerAccounts: 0,
      autoTradingAccounts: 0,
      openTrades: 0,
    }),
    adminUser('user_e2e', 'e2e@example.com', { role: 'ADMIN', subscription: null }),
  ];
  /** Query strings of GET /admin/audit-logs. */
  readonly auditQueries: Record<string, string>[] = [];
  /** Bodies of PUT /admin/users/:id/status. */
  readonly statusChanges: { id: string; body: unknown }[] = [];

  respond(method: string, path: string, body: unknown, query: URLSearchParams): Reply | null {
    if (path === '/monitoring/status' && method === 'GET') {
      return ok({
        status: 'fail',
        workerHeartbeatAt: '2026-12-09T11:59:00.000Z',
        checkedAt: '2026-12-09T11:59:30.000Z',
        checks: [
          { name: 'worker-heartbeat', status: 'ok', message: 'Worker is alive', value: 1000 },
          {
            name: 'feed',
            status: 'fail',
            message: 'No new candles for XAUUSD',
            value: 600000,
          },
        ],
      });
    }
    if (!path.startsWith('/admin/')) return null;
    if (path === '/admin/overview' && method === 'GET') return ok(this.overview());
    if (path === '/admin/users' && method === 'GET') {
      const q = (query.get('q') ?? '').toLowerCase();
      const status = query.get('status');
      const items = this.users.filter(
        (u) => u.email.includes(q) && (status === null || u.status === status),
      );
      return ok(items, { page: 1, pageSize: 20, total: items.length, totalPages: 1 });
    }
    if (path === '/admin/audit-logs' && method === 'GET') {
      this.auditQueries.push(Object.fromEntries(query.entries()));
      const action = query.get('action');
      const items = AUDIT.filter((e) => action === null || e.action === action);
      return ok(items, { page: 1, pageSize: 50, total: items.length, totalPages: 1 });
    }
    const failed = /^\/admin\/queues\/([^/]+)\/failed$/.exec(path);
    if (failed !== null && method === 'GET') {
      return failed[1] === 'execution'
        ? ok([
            {
              id: 'execute:acc:sig',
              name: 'execute',
              reason: 'Broker timeout',
              attempts: 3,
              failedAt: '2026-12-09T11:00:00.000Z',
            },
          ])
        : ok([]);
    }
    const status = /^\/admin\/users\/([^/]+)\/status$/.exec(path);
    if (status !== null && method === 'PUT') {
      const id = status[1] ?? '';
      this.statusChanges.push({ id, body });
      const user = this.users.find((u) => u.id === id);
      if (user === undefined) return fail(404, 'NOT_FOUND', 'User not found');
      const next = (body as { status: string }).status;
      Object.assign(
        user,
        next === 'SUSPENDED'
          ? { status: 'SUSPENDED', autoTradingAccounts: 0 }
          : { status: 'ACTIVE' },
      );
      return ok(user);
    }
    return null;
  }

  private overview() {
    return {
      generatedAt: '2026-12-09T12:00:00.000Z',
      users: { total: 12, active: 9, pendingVerification: 2, suspended: 1, newLast7Days: 4 },
      subscriptions: {
        byStatus: { ACTIVE: 6, TRIAL: 2 },
        byPlan: [
          {
            planId: 'plan_starter',
            code: 'STARTER',
            name: 'Starter',
            priceUsd: '49.00',
            active: 4,
          },
          { planId: 'plan_pro', code: 'PRO', name: 'Pro', priceUsd: '99.00', active: 2 },
        ],
      },
      mrrUsd: '394.00',
      signals: { last24h: 7, last7d: 31, open: 3 },
      trades: { open: 5, openedToday: 4, closedToday: 2, failedToday: 1 },
      queues: QUEUES.map((queue) => ({
        queue,
        waiting: 0,
        active: 0,
        delayed: 0,
        failed: queue === 'execution' ? 1 : 0,
        oldestWaitingMs: null,
      })),
    };
  }
}
