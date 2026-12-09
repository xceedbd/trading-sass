'use client';

import type { BrokerAccountDto, TradeDto } from '@app/shared';
import { Alert, Badge, Button, Spinner } from '@app/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { isLive, netResult, tradeStatus } from '@/lib/trades/trade-status';

const PAGE_SIZE = 20;

export function TradesView() {
  return <RequireAuth>{() => <Trades />}</RequireAuth>;
}

function Trades() {
  const [page, setPage] = useState(1);
  const trades = useQuery({
    queryKey: ['trades', page],
    queryFn: () => api.trades.list(page, PAGE_SIZE),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  });
  const accounts = useQuery({
    queryKey: ['broker-accounts'],
    queryFn: () => api.brokerAccounts.list(),
  });
  if (trades.isPending) return <Spinner label="Loading trades" />;
  if (trades.isError) return <Alert tone="error">{errorMessage(trades.error)}</Alert>;

  const { items, meta } = trades.data;
  const total = meta.total;
  const names = new Map((accounts.data ?? []).map((a) => [a.id, accountName(a)]));
  const live = items.filter(isLive);
  const history = items.filter((t) => !isLive(t));
  const pages = Math.max(1, meta.totalPages);

  if (total === 0) {
    return (
      <p className="text-text-muted">
        No trades yet. Trade a signal from its page, or turn on auto trading on your{' '}
        <Link href="/accounts" className="underline">
          broker account
        </Link>
        .
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-8">
      <TradeTable
        title="Open and pending"
        trades={live}
        names={names}
        empty="Nothing open right now."
      />
      <TradeTable
        title="History"
        trades={history}
        names={names}
        empty="No closed trades on this page."
      />
      {pages > 1 && (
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
            Page {page} of {pages}
          </span>
          <Button
            variant="secondary"
            disabled={page >= pages}
            onClick={() => {
              setPage((p) => p + 1);
            }}
          >
            Older
          </Button>
        </div>
      )}
    </div>
  );
}

function TradeTable({
  title,
  trades,
  names,
  empty,
}: {
  title: string;
  trades: TradeDto[];
  names: Map<string, string>;
  empty: string;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {trades.length === 0 ? (
        <p className="text-sm text-text-muted">{empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-raised text-text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Trade</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Lot</th>
                <th className="px-3 py-2 font-medium">Entry</th>
                <th className="px-3 py-2 font-medium">SL / TP</th>
                <th className="px-3 py-2 font-medium">Result</th>
                <th className="px-3 py-2 font-medium">Account</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((t) => (
                <TradeRow key={t.id} trade={t} account={names.get(t.brokerAccountId) ?? '—'} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function TradeRow({ trade, account }: { trade: TradeDto; account: string }) {
  const status = tradeStatus(trade);
  const net = netResult(trade);
  const negative = net?.startsWith('-') ?? false;
  return (
    <tr className="border-t border-border align-top">
      <td className="px-3 py-2">
        <div className="font-medium">
          <span className={trade.direction === 'BUY' ? 'text-buy' : 'text-sell'}>
            {trade.direction}
          </span>{' '}
          {trade.signalId === null ? (
            trade.symbol
          ) : (
            <Link href={`/signals/${trade.signalId}`} className="underline">
              {trade.symbol}
            </Link>
          )}
        </div>
        <div className="text-xs text-text-muted">
          {trade.source === 'AUTO' ? 'Auto' : 'Manual'} ·{' '}
          {formatDate(trade.openedAt ?? trade.createdAt)}
        </div>
      </td>
      <td className="px-3 py-2">
        <Badge tone={status.tone}>{status.label}</Badge>
        {trade.breakevenAt !== null && (
          <div className="mt-1 text-xs text-text-muted">Stop at break-even</div>
        )}
        {trade.errorMessage !== null && (
          <div className="mt-1 max-w-56 text-xs text-sell">{trade.errorMessage}</div>
        )}
      </td>
      <td className="px-3 py-2">
        {trade.status === 'PARTIALLY_CLOSED' ? `${trade.remainingLot} of ${trade.lot}` : trade.lot}
      </td>
      <td className="px-3 py-2">
        {trade.filledPrice ?? trade.requestedEntry}
        {trade.closePrice !== null && (
          <div className="text-xs text-text-muted">closed {trade.closePrice}</div>
        )}
      </td>
      <td className="px-3 py-2">
        {trade.stopLoss} / {trade.takeProfit}
      </td>
      <td
        className={`px-3 py-2 font-medium ${net === null ? '' : negative ? 'text-sell' : 'text-buy'}`}
      >
        {net ?? '—'}
      </td>
      <td className="px-3 py-2 text-text-muted">{account}</td>
    </tr>
  );
}

const accountName = (a: BrokerAccountDto) => a.label ?? `${a.platform} ${a.login}`;
