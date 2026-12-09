'use client';

import type { Paginated, SignalAlertDto, TradingStyle } from '@app/shared';
import { Alert, Button, SelectField, Spinner } from '@app/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { api, live } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { mergeLiveSignal, STYLE_LABELS } from '@/lib/signals/signal-format';
import { SignalRow } from './signal-row';
import { SignalStats } from './signal-stats';

const PAGE_SIZE = 20;
type SignalPage = Paginated<SignalAlertDto>;
const STYLE_OPTIONS = [
  { value: '', label: 'All styles' },
  ...(Object.keys(STYLE_LABELS) as TradingStyle[]).map((s) => ({
    value: s,
    label: STYLE_LABELS[s],
  })),
];

export function SignalsView() {
  return <RequireAuth>{() => <SignalsDashboard />}</RequireAuth>;
}

function SignalsDashboard() {
  const queryClient = useQueryClient();
  const [style, setStyle] = useState<TradingStyle | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const signals = useQuery({
    queryKey: ['signals', { style, page }],
    queryFn: () => api.signals.list({ style, page, pageSize: PAGE_SIZE }),
  });
  const stats = useQuery({ queryKey: ['signal-stats'], queryFn: () => api.signals.stats() });

  useEffect(
    () =>
      live.onSignal((signal: SignalAlertDto) => {
        setFresh((s) => new Set(s).add(signal.id));
        void queryClient.invalidateQueries({ queryKey: ['signal-stats'] });
        // A new signal belongs on the first page of "all styles" and of its own style.
        for (const filter of [undefined, signal.style]) {
          queryClient.setQueryData<SignalPage>(
            ['signals', { style: filter, page: 1 }],
            (data) =>
              data && {
                items: mergeLiveSignal(data.items, signal, PAGE_SIZE),
                meta: { ...data.meta, total: data.meta.total + 1 },
              },
          );
        }
      }),
    [queryClient],
  );

  return (
    <div className="flex flex-col gap-6">
      {stats.data && <SignalStats stats={stats.data} />}
      <div className="flex items-end justify-between gap-4">
        <SelectField
          label="Style"
          options={STYLE_OPTIONS}
          value={style ?? ''}
          onChange={(e) => {
            setStyle(e.target.value === '' ? undefined : (e.target.value as TradingStyle));
            setPage(1);
          }}
        />
        <Link href="/symbols" className="text-sm text-brand">
          Choose pairs
        </Link>
      </div>
      {signals.isPending ? (
        <Spinner label="Loading signals" />
      ) : signals.isError ? (
        <Alert tone="error">{errorMessage(signals.error)}</Alert>
      ) : signals.data.items.length === 0 ? (
        <p className="text-sm text-text-muted" data-testid="no-signals">
          No signals yet. New signals for your pairs appear here as soon as they are found.
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-2" data-testid="signal-list">
            {signals.data.items.map((signal) => (
              <SignalRow key={signal.id} signal={signal} fresh={fresh.has(signal.id)} />
            ))}
          </ul>
          {signals.data.meta.totalPages > 1 && (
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
                Page {page} of {signals.data.meta.totalPages}
              </span>
              <Button
                variant="secondary"
                disabled={page >= signals.data.meta.totalPages}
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
