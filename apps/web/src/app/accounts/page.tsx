import type { Metadata } from 'next';
import { AccountsView } from './accounts-view';

export const metadata: Metadata = { title: 'Broker accounts' };

export default function AccountsPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Broker accounts</h1>
      <AccountsView />
    </main>
  );
}
