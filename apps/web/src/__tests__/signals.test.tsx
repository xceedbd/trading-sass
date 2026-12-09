import type { SignalAlertDto, SignalDetailDto, SignalStatsDto } from '@app/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SignalDetail } from '@/app/signals/[id]/signal-detail-view';
import { SignalStats } from '@/app/signals/signal-stats';
import { LIVE_PATH, LiveClient } from '@/lib/live/live-client';
import { chartLevels } from '@/lib/signals/chart-levels';
import { mergeLiveSignal } from '@/lib/signals/signal-format';

const alert = (id: string, over: Partial<SignalAlertDto> = {}): SignalAlertDto => ({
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

const detail = (over: Partial<SignalDetailDto> = {}): SignalDetailDto => ({
  ...alert('s1'),
  score: 82,
  confluences: [{ code: 'POI', label: 'H4 order block', timeframe: 'H4' }],
  timeframes: { bias: ['D1'], structure: ['H1'], entry: ['M15', 'M5'] },
  chartTimeframe: 'M5',
  explanation: 'Price swept the Asian low and broke structure.',
  triggeredAt: null,
  closedAt: null,
  resultR: null,
  overlays: {
    poi: { kind: 'ORDER_BLOCK', timeframe: 'H4', top: '2652.000', bottom: '2647.000' },
    target: { source: 'liquidity', timeframe: 'H1', price: '2658.400' },
  },
  ...over,
});

describe('mergeLiveSignal', () => {
  it('puts a new signal first, replaces a repeat and keeps the page size', () => {
    const list = [alert('a'), alert('b'), alert('c')];
    expect(mergeLiveSignal(list, alert('n'), 3).map((s) => s.id)).toEqual(['n', 'a', 'b']);
    expect(
      mergeLiveSignal(list, alert('b', { status: 'TRIGGERED' }), 3).map((s) => [s.id, s.status]),
    ).toEqual([
      ['b', 'TRIGGERED'],
      ['a', 'PENDING'],
      ['c', 'PENDING'],
    ]);
  });
});

describe('chartLevels', () => {
  it('draws the zone, entry, SL, both targets, the POI and the liquidity target', () => {
    expect(chartLevels(detail()).map((l) => [l.title, l.price])).toEqual([
      ['Zone top', '2651.250'],
      ['Zone bottom', '2650.100'],
      ['Entry', '2650.500'],
      ['SL', '2648.000'],
      ['TP1 (1:2)', '2655.500'],
      ['TP', '2658.000'],
      ['H4 POI', '2652.000'],
      ['H4 POI', '2647.000'],
      ['H1 liquidity', '2658.400'],
    ]);
    expect(chartLevels(detail({ overlays: { poi: null, target: null } }))).toHaveLength(6);
  });
});

describe('LiveClient', () => {
  it('connects to the API origin with the access token and fans out signals', () => {
    const handlers = new Map<string, (arg?: unknown) => void>();
    const calls: { url: string; opts: Record<string, unknown> }[] = [];
    let disconnected = false;
    const fakeSocket = {
      active: false,
      connected: true,
      on: (event: string, fn: (arg?: unknown) => void) => {
        handlers.set(event, fn);
        return fakeSocket;
      },
      connect: () => fakeSocket,
      disconnect: () => {
        disconnected = true;
        return fakeSocket;
      },
    };
    const client = new LiveClient({
      apiUrl: 'https://api.example.com/api/v1',
      getAccessToken: () => 'tok',
      refreshSession: () => Promise.resolve(true),
      connect: ((url: string, opts: Record<string, unknown>) => {
        calls.push({ url, opts });
        return fakeSocket;
      }) as never,
    });
    const got: string[] = [];
    const off1 = client.onSignal((s) => got.push(`1:${s.id}`));
    const off2 = client.onSignal((s) => got.push(`2:${s.id}`));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://api.example.com');
    expect(calls[0]?.opts['path']).toBe(LIVE_PATH);
    let auth: unknown;
    (calls[0]?.opts['auth'] as (cb: (data: unknown) => void) => void)((data) => {
      auth = data;
    });
    expect(auth).toEqual({ token: 'tok' });

    handlers.get('signal.created')?.(alert('s9'));
    expect(got).toEqual(['1:s9', '2:s9']);
    off1();
    expect(disconnected).toBe(false);
    off2();
    expect(disconnected).toBe(true);
  });
});

describe('signal pages', () => {
  const render = (node: React.ReactNode) =>
    renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>,
    );

  it('shows stats tiles with a dash when nothing is decided yet', () => {
    const stats: SignalStatsDto = {
      total: 2,
      open: 2,
      closed: 0,
      wins: 0,
      losses: 0,
      breakeven: 0,
      winRate: null,
      totalR: '0.00',
      averageR: null,
    };
    const html = render(<SignalStats stats={stats} />);
    expect(html).toContain('Win rate');
    expect(html).toContain('—');
    expect(html).toContain('0.00R');
  });

  it('shows levels, confluences and the AI explanation', () => {
    const html = render(<SignalDetail signal={detail()} candles={[]} />);
    expect(html).toContain('2650.100 – 2651.250');
    expect(html).toContain('1:3.00');
    expect(html).toContain('H4 order block');
    expect(html).toContain('Price swept the Asian low');
    expect(html).toContain('No chart data for this signal yet.');
    const pending = render(<SignalDetail signal={detail({ explanation: null })} candles={null} />);
    expect(pending).toContain('The explanation is being written.');
  });
});
