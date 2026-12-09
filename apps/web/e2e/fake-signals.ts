import type { WebSocketRoute } from '@playwright/test';

type Reply = [number, unknown];
const ok = (data: unknown, meta?: unknown): Reply => [
  200,
  meta === undefined ? { success: true, data } : { success: true, data, meta },
];

export const sampleSignal = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  symbol: 'XAUUSD',
  digits: 3,
  style: 'DAY',
  direction: 'BUY',
  status: 'PENDING',
  entryLow: '2650.100',
  entryHigh: '2651.250',
  entry: '2650.500',
  stopLoss: '2648.000',
  takeProfit1: '2655.500',
  takeProfitFinal: '2658.000',
  riskReward: '3.00',
  confluenceCount: 3,
  expiresAt: '2026-12-09T18:00:00.000Z',
  createdAt: '2026-12-09T12:00:00.000Z',
  ...over,
});

/**
 * `/signals/*` plus a fake Socket.IO server on the live WebSocket (engine.io
 * v4 frames: `0` open, `40` connect, `42` event), so tests can push a signal.
 */
export class FakeSignals {
  readonly signals: ReturnType<typeof sampleSignal>[] = [sampleSignal('sig_1')];
  /** Tokens the browser sent when it connected the live socket. */
  readonly liveTokens: string[] = [];
  private sockets: WebSocketRoute[] = [];

  respond(method: string, path: string): Reply | null {
    if (method !== 'GET' || !path.startsWith('/signals')) return null;
    if (path === '/signals') {
      return ok(this.signals, {
        page: 1,
        pageSize: 20,
        total: this.signals.length,
        totalPages: 1,
      });
    }
    if (path === '/signals/stats') {
      return ok({
        total: this.signals.length,
        open: this.signals.length,
        closed: 4,
        wins: 3,
        losses: 1,
        breakeven: 0,
        winRate: '75.0',
        totalR: '8.50',
        averageR: '2.13',
      });
    }
    const match = /^\/signals\/([^/]+)(\/candles)?$/.exec(path);
    const signal = this.signals.find((s) => s.id === match?.[1]);
    if (!match || !signal) return null;
    if (match[2] === '/candles') {
      const start = Date.UTC(2026, 11, 9, 10, 0) / 1000;
      return ok(
        Array.from({ length: 30 }, (_, i) => ({
          time: start + i * 300,
          open: '2650.000',
          high: '2652.000',
          low: '2649.000',
          close: i % 2 === 0 ? '2651.000' : '2649.500',
        })),
      );
    }
    return ok({
      ...signal,
      score: 82,
      confluences: [
        { code: 'POI', label: 'H4 order block', timeframe: 'H4' },
        { code: 'SWEEP', label: 'Asian low swept', timeframe: 'M15' },
        { code: 'BOS', label: 'Break of structure', timeframe: 'M5' },
      ],
      timeframes: { bias: ['D1', 'H12', 'H6'], structure: ['H1', 'M30'], entry: ['M15', 'M5'] },
      chartTimeframe: 'M5',
      explanation: 'Price swept the Asian low inside the H4 order block and broke structure.',
      triggeredAt: null,
      closedAt: null,
      resultR: null,
      overlays: {
        poi: { kind: 'ORDER_BLOCK', timeframe: 'H4', top: '2652.000', bottom: '2647.000' },
        target: { source: 'liquidity', timeframe: 'H1', price: '2658.400' },
      },
    });
  }

  onSocket(ws: WebSocketRoute): void {
    this.sockets.push(ws);
    ws.onMessage((message) => {
      const text = String(message);
      if (text.startsWith('40')) {
        const auth = JSON.parse(text.slice(2) || '{}') as { token?: string };
        this.liveTokens.push(auth.token ?? '');
        ws.send('40{"sid":"e2e-socket"}');
      }
    });
    ws.send(
      '0{"sid":"e2e-eio","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
    );
  }

  /** The worker found a signal: push it to every open live socket. */
  push(signal: ReturnType<typeof sampleSignal>): void {
    this.signals.unshift(signal);
    for (const ws of this.sockets) ws.send(`42${JSON.stringify(['signal.created', signal])}`);
  }
}
