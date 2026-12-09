'use client';

import type { SignalCandleDto, SignalDetailDto } from '@app/shared';
import { Alert, Badge, Card, Spinner } from '@app/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMemo } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { chartLevels } from '@/lib/signals/chart-levels';
import { formatDateTime, STATUS_LABELS, STYLE_LABELS } from '@/lib/signals/signal-format';
import { SignalChart } from './signal-chart';
import { TradeTicket } from './trade-ticket';

/** A signal can still be traded until price leaves the setup. */
const TRADABLE = new Set(['PENDING', 'TRIGGERED']);

export function SignalDetailView() {
  return <RequireAuth>{() => <SignalLoader />}</RequireAuth>;
}

function SignalLoader() {
  const { id } = useParams<{ id: string }>();
  const signal = useQuery({ queryKey: ['signal', id], queryFn: () => api.signals.detail(id) });
  const candles = useQuery({
    queryKey: ['signal-candles', id],
    queryFn: () => api.signals.candles(id),
  });
  if (signal.isPending) return <Spinner label="Loading signal" />;
  if (signal.isError) return <Alert tone="error">{errorMessage(signal.error)}</Alert>;
  return <SignalDetail signal={signal.data} candles={candles.data ?? null} />;
}

export function SignalDetail({
  signal,
  candles,
}: {
  signal: SignalDetailDto;
  candles: SignalCandleDto[] | null;
}) {
  const levels = useMemo(() => chartLevels(signal), [signal]);
  const status = STATUS_LABELS[signal.status];
  const rows: [string, string][] = [
    ['Entry zone', `${signal.entryLow} – ${signal.entryHigh}`],
    ['Entry', signal.entry],
    ['Stop loss', signal.stopLoss],
    ['TP1 (close 50%, SL to entry)', signal.takeProfit1],
    ['Final TP', signal.takeProfitFinal],
    ['Risk : reward', `1:${signal.riskReward}`],
    ['Score', String(signal.score)],
    ['Expires', formatDateTime(signal.expiresAt)],
  ];
  if (signal.resultR !== null) rows.push(['Result', `${signal.resultR}R`]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">
          {signal.symbol}{' '}
          <span className={signal.direction === 'BUY' ? 'text-buy' : 'text-sell'}>
            {signal.direction}
          </span>
        </h1>
        <div className="flex items-center gap-2">
          <Badge tone="neutral">{STYLE_LABELS[signal.style]}</Badge>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
      </div>
      <Card>
        {candles === null ? (
          <Spinner label="Loading chart" />
        ) : candles.length === 0 ? (
          <p className="text-sm text-text-muted">No chart data for this signal yet.</p>
        ) : (
          <SignalChart candles={candles} levels={levels} digits={signal.digits} />
        )}
        <p className="mt-2 text-xs text-text-muted">{signal.chartTimeframe} candles</p>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-lg font-semibold">Levels</h2>
          <dl className="grid grid-cols-2 gap-y-2 text-sm" data-testid="signal-levels">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-text-muted">{label}</dt>
                <dd className="font-mono">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card>
          <h2 className="mb-3 text-lg font-semibold">
            Confluences ({String(signal.confluences.length)})
          </h2>
          <ul className="flex flex-col gap-1 text-sm">
            {signal.confluences.map((c) => (
              <li key={`${c.code}-${c.timeframe}`}>
                <span className="font-medium">{c.timeframe}</span> {c.label}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-text-muted">
            Bias {signal.timeframes.bias.join(', ')} · structure{' '}
            {signal.timeframes.structure.join(', ')} · entry {signal.timeframes.entry.join(', ')}
          </p>
        </Card>
      </div>
      {TRADABLE.has(signal.status) && (
        <Card>
          <h2 className="mb-3 text-lg font-semibold">Trade this signal</h2>
          <TradeTicket signal={signal} />
        </Card>
      )}
      <Card>
        <h2 className="mb-2 text-lg font-semibold">Why this signal</h2>
        {signal.explanation === null ? (
          <p className="text-sm text-text-muted">The explanation is being written.</p>
        ) : (
          <p className="whitespace-pre-line text-sm" data-testid="signal-explanation">
            {signal.explanation}
          </p>
        )}
      </Card>
      <Link href="/signals" className="text-sm text-brand">
        ← All signals
      </Link>
    </div>
  );
}
