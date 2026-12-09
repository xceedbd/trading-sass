'use client';

import type { BrokerAccountDto } from '@app/shared';
import { Alert, Badge, Button, Card, type BadgeTone } from '@app/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { AutoTradingPanel } from './auto-trading-panel';
import { BROKER_ACCOUNTS_KEY } from './query-keys';

const STATUS: Record<BrokerAccountDto['status'], { label: string; tone: BadgeTone }> = {
  PENDING: { label: 'Detecting broker', tone: 'warning' },
  DEPLOYING: { label: 'Starting', tone: 'warning' },
  CONNECTED: { label: 'Connected', tone: 'success' },
  DISCONNECTED: { label: 'Disconnected', tone: 'danger' },
  ERROR: { label: 'Error', tone: 'danger' },
  REMOVED: { label: 'Removed', tone: 'neutral' },
};

export function AccountCard({ account }: { account: BrokerAccountDto }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<'refresh' | 'remove' | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = STATUS[account.status];
  const name = account.label ?? `${account.platform} ${account.login}`;

  const run = async (action: 'refresh' | 'remove') => {
    setBusy(action);
    setError(null);
    try {
      if (action === 'refresh') await api.brokerAccounts.refresh(account.id);
      else await api.brokerAccounts.remove(account.id);
      await queryClient.invalidateQueries({ queryKey: BROKER_ACCOUNTS_KEY });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
      setConfirmRemove(false);
    }
  };

  return (
    <Card>
      <section aria-label={name} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{name}</h2>
            <p className="text-sm text-text-muted">
              {account.server} · {account.login} · {account.platform}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge tone={account.isDemo ? 'neutral' : 'warning'}>
              {account.isDemo ? 'Demo' : 'Real money'}
            </Badge>
            <Badge tone="neutral">
              {account.accessType === 'TRADING' ? 'Trading' : 'View only'}
            </Badge>
            <Badge tone={status.tone}>{status.label}</Badge>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <Fact label="Balance" value={money(account.balance, account.currency)} />
          <Fact label="Equity" value={money(account.equity, account.currency)} />
          <Fact
            label="Leverage"
            value={account.leverage === null ? '—' : `1:${String(account.leverage)}`}
          />
          <Fact label="Last update" value={formatDate(account.lastSyncedAt)} />
        </dl>
        {account.lastError !== null && <Alert tone="error">{account.lastError}</Alert>}
        <AutoTradingPanel account={account} />
        {error !== null && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            loading={busy === 'refresh'}
            onClick={() => void run('refresh')}
          >
            Refresh status
          </Button>
          {confirmRemove ? (
            <>
              <Button
                variant="primary"
                loading={busy === 'remove'}
                onClick={() => void run('remove')}
              >
                Yes, remove {name}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setConfirmRemove(false);
                }}
              >
                Keep it
              </Button>
            </>
          ) : (
            <Button
              variant="ghost"
              onClick={() => {
                setConfirmRemove(true);
              }}
            >
              Remove account
            </Button>
          )}
        </div>
      </section>
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-text-muted">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}

const money = (amount: string | null, currency: string | null) =>
  amount === null ? '—' : `${amount}${currency === null ? '' : ` ${currency}`}`;
