'use client';

import type { AdminOverviewDto, QueueCountsDto, SystemCheckStatus } from '@app/shared';
import { Alert, Badge, Button, Card, Spinner, type BadgeTone } from '@app/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatUsd } from '@/lib/format';

export function AdminDashboard() {
  return <RequireAuth role="ADMIN">{() => <Overview />}</RequireAuth>;
}

function Overview() {
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['admin', 'overview'],
    queryFn: () => api.admin.overview(),
    refetchInterval: 30_000,
  });
  if (isPending) return <Spinner label="Loading dashboard" />;
  if (isError) return <Alert tone="error">{errorMessage(error)}</Alert>;
  return (
    <div className="flex flex-col gap-8">
      <section aria-label="Key numbers" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="MRR" value={formatUsd(data.mrrUsd)} hint="Active paid plans" />
        <Stat
          label="Customers"
          value={String(data.users.active)}
          hint={`${String(data.users.newLast7Days)} new this week · ${String(data.users.pendingVerification)} unverified`}
        />
        <Stat
          label="Signals (24h)"
          value={String(data.signals.last24h)}
          hint={`${String(data.signals.open)} open · ${String(data.signals.last7d)} this week`}
        />
        <Stat
          label="Open trades"
          value={String(data.trades.open)}
          hint={`${String(data.trades.openedToday)} opened · ${String(data.trades.closedToday)} closed today`}
        />
      </section>
      {data.trades.failedToday > 0 && (
        <Alert tone="error">
          {data.trades.failedToday} order{data.trades.failedToday === 1 ? '' : 's'} failed or were
          rejected today.
        </Alert>
      )}
      <SystemHealth />
      <Plans data={data} />
      <Queues queues={data.queues} />
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card>
      <p className="text-sm text-text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold" data-testid={`stat-${label}`}>
        {value}
      </p>
      <p className="mt-1 text-xs text-text-muted">{hint}</p>
    </Card>
  );
}

function Plans({ data }: { data: AdminOverviewDto }) {
  const statuses = Object.entries(data.subscriptions.byStatus);
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Subscriptions</h2>
      <div className="flex flex-wrap gap-2 text-sm">
        {statuses.length === 0 && <span className="text-text-muted">No subscriptions yet.</span>}
        {statuses.map(([status, count]) => (
          <Badge key={status}>
            {status.replace('_', ' ').toLowerCase()}: {count}
          </Badge>
        ))}
      </div>
      {data.subscriptions.byPlan.length > 0 && (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="text-text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Plan</th>
                <th className="px-4 py-3 font-medium">Price</th>
                <th className="px-4 py-3 font-medium">Paying</th>
              </tr>
            </thead>
            <tbody>
              {data.subscriptions.byPlan.map((p) => (
                <tr key={p.planId} className="border-t border-border">
                  <td className="px-4 py-3">{p.name}</td>
                  <td className="px-4 py-3">{formatUsd(p.priceUsd)}</td>
                  <td className="px-4 py-3">{p.active}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </section>
  );
}

function Queues({ queues }: { queues: QueueCountsDto[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Worker queues</h2>
      {queues.length === 0 ? (
        <Alert tone="info">Queue numbers are unavailable (Redis not reachable).</Alert>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="text-text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Queue</th>
                <th className="px-4 py-3 font-medium">Waiting</th>
                <th className="px-4 py-3 font-medium">Active</th>
                <th className="px-4 py-3 font-medium">Delayed</th>
                <th className="px-4 py-3 font-medium">Failed</th>
              </tr>
            </thead>
            <tbody>
              {queues.map((q) => (
                <QueueRow
                  key={q.queue}
                  queue={q}
                  open={open === q.queue}
                  onToggle={() => {
                    setOpen(open === q.queue ? null : q.queue);
                  }}
                />
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </section>
  );
}

function QueueRow({
  queue,
  open,
  onToggle,
}: {
  queue: QueueCountsDto;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <tr className="border-t border-border" data-testid={`queue-${queue.queue}`}>
        <td className="px-4 py-3 font-mono">{queue.queue}</td>
        <td className="px-4 py-3">{queue.waiting}</td>
        <td className="px-4 py-3">{queue.active}</td>
        <td className="px-4 py-3">{queue.delayed}</td>
        <td className="px-4 py-3">
          {queue.failed === 0 ? (
            0
          ) : (
            <Button variant="secondary" onClick={onToggle}>
              {open ? 'Hide' : `${String(queue.failed)} failed`}
            </Button>
          )}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={5} className="px-4 pb-4">
            <FailedJobs queue={queue.queue} />
          </td>
        </tr>
      )}
    </>
  );
}

function FailedJobs({ queue }: { queue: string }) {
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['admin', 'failed', queue],
    queryFn: () => api.admin.failedJobs(queue),
  });
  if (isPending) return <Spinner label="Loading failed jobs" />;
  if (isError) return <Alert tone="error">{errorMessage(error)}</Alert>;
  if (data.length === 0) return <p className="text-text-muted">No failed jobs kept.</p>;
  return (
    <ul className="flex flex-col gap-2 text-xs">
      {data.map((j) => (
        <li key={j.id} className="rounded-lg border border-border p-2">
          <span className="font-mono">{j.id}</span> · {j.name} · {j.attempts} tries
          <p className="mt-1 text-sell">{j.reason}</p>
        </li>
      ))}
    </ul>
  );
}

const CHECK_TONE: Record<SystemCheckStatus, BadgeTone> = {
  ok: 'success',
  warn: 'warning',
  fail: 'danger',
  skipped: 'neutral',
};
const CHECK_LABEL: Record<SystemCheckStatus, string> = {
  ok: 'OK',
  warn: 'Warning',
  fail: 'Failing',
  skipped: 'Skipped',
};

/** Live system health from the worker's monitor (F-043). */
function SystemHealth() {
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['admin', 'system'],
    queryFn: () => api.admin.systemStatus(),
    refetchInterval: 30_000,
  });
  return (
    <section className="flex flex-col gap-3" aria-label="System health">
      <div className="flex items-center gap-3">
        <h2 className="text-lg font-semibold">System health</h2>
        {data !== undefined && (
          <span data-testid="system-status">
            <Badge tone={CHECK_TONE[data.status]}>{CHECK_LABEL[data.status]}</Badge>
          </span>
        )}
      </div>
      {isPending ? (
        <Spinner label="Loading system health" />
      ) : isError ? (
        <Alert tone="error">{errorMessage(error)}</Alert>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-border text-sm">
            {data.checks.map((c) => (
              <li
                key={c.name}
                className="flex items-center gap-3 px-4 py-3"
                data-testid={`check-${c.name}`}
              >
                <Badge tone={CHECK_TONE[c.status]}>{CHECK_LABEL[c.status]}</Badge>
                <span className="font-mono text-xs">{c.name}</span>
                <span className="text-text-muted">{c.message}</span>
              </li>
            ))}
          </ul>
          <p className="border-t border-border px-4 py-2 text-xs text-text-muted">
            Last check{' '}
            {data.checkedAt === null ? 'never' : new Date(data.checkedAt).toLocaleTimeString()}.
            Failing checks alert admins on Telegram, push and in the app.
          </p>
        </Card>
      )}
    </section>
  );
}
