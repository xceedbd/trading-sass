type Reply = [number, unknown];

const ok = (data: unknown, status = 200, meta?: unknown): Reply => [
  status,
  meta === undefined ? { success: true, data } : { success: true, data, meta },
];
const fail = (status: number, code: string, message: string): Reply => [
  status,
  { success: false, error: { code, message, requestId: 'e2e' } },
];

const DEFAULTS = {
  structure: { atrPeriod: 14 },
  zone: {},
  liquidity: {},
  range: {},
  signal: { minConfluences: 3, minRiskReward: 3 },
};

/** Real ids are cuids (20-32 chars); the shared id schema checks that. */
const id = (n: number) => `cmengine${String(n).padStart(17, '0')}`;

const config = (n: number, version: number, isActive: boolean, params: unknown = DEFAULTS) => ({
  id: id(n),
  style: 'DAY',
  version,
  isActive,
  notes: version === 1 ? 'Seed' : null,
  createdBy: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  params,
  signals: isActive ? 12 : 0,
  backtestRuns: 1,
});

export const DONE_RUN_ID = 'cmbacktest000000000000done';

/** `/admin/engine-configs*` and `/admin/backtests*` for F-041. */
export class FakeEngine {
  configs = [config(1, 1, true)];
  readonly saved: unknown[] = [];
  readonly started: Record<string, unknown>[] = [];
  runs: Record<string, unknown>[] = [
    {
      id: DONE_RUN_ID,
      style: 'DAY',
      engineConfigId: id(1),
      engineConfigVersion: 1,
      symbolIds: ['sym_xau'],
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-07-01T00:00:00.000Z',
      status: 'DONE',
      options: { spreadPoints: 0, commissionPoints: 0, lookbackBars: 300 },
      metrics: {
        signals: 10,
        trades: 8,
        wins: 4,
        losses: 4,
        breakeven: 0,
        winRate: 0.5,
        expectancyR: 0.75,
        totalR: 6,
        profitFactor: 2.5,
        maxDrawdownR: 2,
        avgPlannedRR: 3.4,
        tradesPerMonth: 1.3,
        byOutcome: {},
      },
      error: null,
      createdBy: 'user_e2e',
      createdAt: '2026-12-08T10:00:00.000Z',
      finishedAt: '2026-12-08T10:01:00.000Z',
    },
  ];

  respond(method: string, path: string, body: unknown): Reply | null {
    if (path === '/admin/engine-configs' && method === 'GET') {
      return ok([...this.configs].sort((a, b) => b.version - a.version));
    }
    if (path.startsWith('/admin/engine-configs/defaults/')) return ok(DEFAULTS);
    if (path === '/admin/engine-configs' && method === 'POST') {
      const dto = body as { params: { signal?: { minRiskReward?: number } }; notes?: string };
      this.saved.push(body);
      if ((dto.params.signal?.minRiskReward ?? 3) < 3) {
        return fail(400, 'VALIDATION_ERROR', 'Invalid signal params: minRiskReward too small');
      }
      const next = config(this.configs.length + 1, this.configs.length + 1, false, dto.params);
      this.configs.push({ ...next, notes: dto.notes ?? null });
      return ok(next, 201);
    }
    const activate = /^\/admin\/engine-configs\/([^/]+)\/activate$/.exec(path);
    if (activate !== null && method === 'POST') {
      for (const c of this.configs) c.isActive = c.id === activate[1];
      return ok(this.configs.find((c) => c.id === activate[1]));
    }
    if (path === '/admin/backtests' && method === 'GET') {
      return ok(this.runs, 200, { page: 1, pageSize: 20, total: this.runs.length, totalPages: 1 });
    }
    if (path === '/admin/backtests' && method === 'POST') {
      const dto = body as Record<string, unknown>;
      this.started.push(dto);
      const run = {
        ...this.runs[0],
        ...dto,
        id: `cmbacktest${String(this.runs.length).padStart(16, '0')}`,
        status: 'QUEUED',
        metrics: null,
        engineConfigVersion: 1,
        createdAt: '2026-12-09T12:00:00.000Z',
      };
      this.runs = [run, ...this.runs];
      return ok(run, 202);
    }
    const trades = /^\/admin\/backtests\/([^/]+)\/trades$/.exec(path);
    if (trades !== null) {
      return ok([
        {
          id: 'bt_trade_1',
          symbol: 'XAUUSD',
          direction: 'BUY',
          entryTime: '2026-02-03T08:15:00.000Z',
          entry: '2031.50',
          stopLoss: '2026.50',
          takeProfit: '2046.50',
          exitTime: '2026-02-03T12:00:00.000Z',
          exitPrice: '2046.50',
          resultR: '3.00',
          meta: {},
        },
      ]);
    }
    const one = /^\/admin\/backtests\/([^/]+)$/.exec(path);
    if (one !== null) {
      const run = this.runs.find((r) => r['id'] === one[1]);
      return run === undefined ? fail(404, 'NOT_FOUND', 'Backtest run not found') : ok(run);
    }
    return null;
  }
}
