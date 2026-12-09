'use client';

import { Alert, Spinner } from '@app/ui';
import { useQuery } from '@tanstack/react-query';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { AccountCard } from './account-card';
import { ConnectForm } from './connect-form';
import { BROKER_ACCOUNTS_KEY } from './query-keys';

export function AccountsView() {
  return <RequireAuth>{() => <Accounts />}</RequireAuth>;
}

function Accounts() {
  const accounts = useQuery({
    queryKey: BROKER_ACCOUNTS_KEY,
    queryFn: () => api.brokerAccounts.list(),
  });
  return (
    <div className="flex flex-col gap-6">
      {accounts.isPending && <Spinner label="Loading broker accounts" />}
      {accounts.isError && <Alert tone="error">{errorMessage(accounts.error)}</Alert>}
      {accounts.data?.length === 0 && (
        <p className="text-text-muted">
          No broker account yet. Connect your MT4 or MT5 account below to trade signals.
        </p>
      )}
      {accounts.data?.map((account) => (
        <AccountCard key={account.id} account={account} />
      ))}
      <ConnectForm />
    </div>
  );
}
