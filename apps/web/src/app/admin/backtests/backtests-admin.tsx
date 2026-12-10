'use client';

import type { BacktestRunDto } from '@app/shared';
import { Alert, Badge, Button, Card, Spinner } from '@app/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { BacktestForm } from './backtest-form';
import { percent, readMetrics, rMultiple, statusTone } from './backtest-format';

const PAGE_SIZE = 20;

export function BacktestsAdmin() {
  return <RequireAuth role="ADMIN">{() => <Backtests />}</RequireAuth>;
}

function Backtests() {
  const [page, setPage] = useState(1);
  const [starting, setStarting] = useState(false);
  const runs = useQuery({
    queryKey: ['admin', 'backtests', page],
    queryFn: () => api.engine.backtests(page, PAGE_SIZE),
    placeholderData: keepPreviousData,
    refetchInterval: (query) =>
      query.state.data?.items.some((r) => r.status === 'QUEUED' || r.status === 'RUNNING')
        ? 5_000
        : false,
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button
          variant={starting ? 'secondary' : 'primary'}
          onClick={() => {
            setStarting((v) => !v);
          }}
        >
          {starting ? 'Close' : 'New backtest'}
        </Button>
      </div>
      {starting && (
        <Card>
          <h2 className="mb-4 text-lg font-semibold">New backtest</h2>
          <BacktestForm
            onStarted={() => {
              setStarting(false);
              setPage(1);
            }}
          />
        </Card>
      )}
      {runs.isPending ? (
        <Spinner label="Loading backtests" />
      ) : runs.isError ? (
        <Alert tone="error">{errorMessage(runs.error)}</Alert>
      ) : runs.data.items.length === 0 ? (
        <p className="text-text-muted">No backtests yet.</p>
      ) : (
        <>
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="text-text-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">Started</th>
                  <th className="px-4 py-3 font-medium">Style</th>
                  <th className="px-4 py-3 font-medium">Window</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Result</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {runs.data.items.map((run) => (
                  <RunRow key={run.id} run={run} />
                ))}
              </tbody>
            </table>
          </Card>
          {runs.data.meta.totalPages > 1 && (
            <div className="flex items-center gap-3 text-sm">
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => {
                  setPage((p) => p - 1);
                }}
              >
                Newer
              </Button>
              <span className="text-text-muted">
                Page {page} of {runs.data.meta.totalPages}
              </span>
              <Button
                variant="secondary"
                disabled={page >= runs.data.meta.totalPages}
                onClick={() => {
                  setPage((p) => p + 1);
                }}
              >
                Older
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function RunRow({ run }: { run: BacktestRunDto }) {
  const metrics = readMetrics(run.metrics);
  return (
    <tr className="border-t border-border" data-testid={`run-${run.id}`}>
      <td className="px-4 py-3">{formatDate(run.createdAt)}</td>
      <td className="px-4 py-3">
        {run.style.toLowerCase()} · v{run.engineConfigVersion}
        <span className="block text-xs text-text-muted">
          {run.symbolIds.length} symbol{run.symbolIds.length === 1 ? '' : 's'}
        </span>
      </td>
      <td className="px-4 py-3">
        {formatDate(run.from)} – {formatDate(run.to)}
      </td>
      <td className="px-4 py-3">
        <Badge tone={statusTone(run.status)}>{run.status.toLowerCase()}</Badge>
      </td>
      <td className="px-4 py-3">
        {metrics === null
          ? '—'
          : `${rMultiple(metrics.totalR)} · ${String(metrics.trades)} trades · ${percent(metrics.winRate)} won`}
      </td>
      <td className="px-4 py-3 text-right">
        <Link href={`/admin/backtests/${run.id}`} className="underline">
          Details
        </Link>
      </td>
    </tr>
  );
}
