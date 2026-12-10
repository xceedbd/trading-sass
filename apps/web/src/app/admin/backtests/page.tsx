import type { Metadata } from 'next';
import { AdminNav } from '../admin-nav';
import { BacktestsAdmin } from './backtests-admin';

export const metadata: Metadata = { title: 'Backtests · Admin' };

export default function AdminBacktestsPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <header className="flex flex-col gap-3">
        <AdminNav current="/admin/backtests" />
        <h1 className="text-3xl font-bold tracking-tight">Backtests</h1>
        <p className="text-text-muted">
          Replay stored candles through an engine version, with the same code as live analysis.
        </p>
      </header>
      <BacktestsAdmin />
    </main>
  );
}
