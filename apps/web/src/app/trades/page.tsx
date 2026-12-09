import type { Metadata } from 'next';
import { TradesView } from './trades-view';

export const metadata: Metadata = { title: 'Trades' };

export default function TradesPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Trades</h1>
      <TradesView />
    </main>
  );
}
