'use client';

import type { BacktestRunDto } from '@app/shared';
import { Alert, Badge, Card, Spinner } from '@app/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { percent, readMetrics, rMultiple, statusTone, type RunMetrics } from '../backtest-format';

export function BacktestDetail() {
  return <RequireAuth role="ADMIN">{() => <Detail />}</RequireAuth>;
}

function Detail() {
  const { id } = useParams<{ id: string }>();
  const run = useQuery({
    queryKey: ['admin', 'backtest', id],
    queryFn: () => api.engine.backtest(id),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'QUEUED' || status === 'RUNNING' ? 5_000 : false;
    },
  });
  const done = run.data?.status === 'DONE';
  const trades = useQuery({
    queryKey: ['admin', 'backtest', id, 'trades'],
    queryFn: () => api.engine.backtestTrades(id),
    enabled: done,
  });

  if (run.isPending) return <Spinner label="Loading backtest" />;
  if (run.isError) return <Alert tone="error">{errorMessage(run.error)}</Alert>;
  const metrics = readMetrics(run.data.metrics);

  return (
    <div className="flex flex-col gap-6">
      <Header run={run.data} />
      {run.data.status === 'FAILED' && (
        <Alert tone="error" title="The run failed">
          {run.data.error ?? 'No reason recorded.'}
        </Alert>
      )}
      {(run.data.status === 'QUEUED' || run.data.status === 'RUNNING') && (
        <Alert tone="info">
          This run is {run.data.status.toLowerCase()}. The page updates itself.
        </Alert>
      )}
      {metrics !== null && <Metrics metrics={metrics} />}
      {done && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Trades</h2>
          {trades.isPending ? (
            <Spinner label="Loading trades" />
          ) : trades.isError ? (
            <Alert tone="error">{errorMessage(trades.error)}</Alert>
          ) : trades.data.length === 0 ? (
            <p className="text-text-muted">No signals in this window.</p>
          ) : (
            <Card className="overflow-x-auto p-0">
              <table className="w-full text-left text-sm">
                <thead className="text-text-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Entry time</th>
                    <th className="px-4 py-3 font-medium">Symbol</th>
                    <th className="px-4 py-3 font-medium">Side</th>
                    <th className="px-4 py-3 font-medium">Entry / SL / TP</th>
                    <th className="px-4 py-3 font-medium">Exit</th>
                    <th className="px-4 py-3 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {trades.data.map((t) => (
                    <tr key={t.id} className="border-t border-border">
                      <td className="px-4 py-3">
                        {new Date(t.entryTime).toISOString().slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="px-4 py-3">{t.symbol}</td>
                      <td
                        className={
                          t.direction === 'BUY' ? 'px-4 py-3 text-buy' : 'px-4 py-3 text-sell'
                        }
                      >
                        {t.direction.toLowerCase()}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">
                        {t.entry} / {t.stopLoss} / {t.takeProfit}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{t.exitPrice ?? '—'}</td>
                      <td className="px-4 py-3">
                        {t.resultR === null ? 'not filled' : `${t.resultR}R`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </section>
      )}
    </div>
  );
}

function Header({ run }: { run: BacktestRunDto }) {
  return (
    <header className="flex flex-col gap-2">
      <Link href="/admin/backtests" className="text-sm text-text-muted underline">
        All backtests
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-bold tracking-tight">
          {run.style.charAt(0) + run.style.slice(1).toLowerCase()} backtest · v
          {run.engineConfigVersion}
        </h1>
        <Badge tone={statusTone(run.status)}>{run.status.toLowerCase()}</Badge>
      </div>
      <p className="text-text-muted">
        {formatDate(run.from)} – {formatDate(run.to)} · {run.symbolIds.length} symbol
        {run.symbolIds.length === 1 ? '' : 's'} · started {formatDate(run.createdAt)}
      </p>
    </header>
  );
}

function Metrics({ metrics }: { metrics: RunMetrics }) {
  const tiles: [string, string][] = [
    ['Total', rMultiple(metrics.totalR)],
    ['Per trade', rMultiple(metrics.expectancyR)],
    ['Win rate', percent(metrics.winRate)],
    ['Trades', `${String(metrics.trades)} of ${String(metrics.signals)} signals`],
    [
      'Profit factor',
      metrics.profitFactor === null ? 'no losses' : metrics.profitFactor.toFixed(2),
    ],
    ['Max drawdown', `${metrics.maxDrawdownR.toFixed(2)}R`],
    ['Planned RR', `1:${metrics.avgPlannedRR.toFixed(2)}`],
    ['Per month', metrics.tradesPerMonth.toFixed(1)],
  ];
  return (
    <section aria-label="Results" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {tiles.map(([label, value]) => (
        <Card key={label}>
          <p className="text-sm text-text-muted">{label}</p>
          <p className="mt-1 text-xl font-bold" data-testid={`metric-${label}`}>
            {value}
          </p>
        </Card>
      ))}
    </section>
  );
}
