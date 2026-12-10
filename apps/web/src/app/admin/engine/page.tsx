import type { Metadata } from 'next';
import { AdminNav } from '../admin-nav';
import { EngineAdmin } from './engine-admin';

export const metadata: Metadata = { title: 'Engine · Admin' };

export default function AdminEnginePage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <header className="flex flex-col gap-3">
        <AdminNav current="/admin/engine" />
        <h1 className="text-3xl font-bold tracking-tight">Engine settings</h1>
        <p className="text-text-muted">
          Each save is a new version. Live analysis uses the active version of each style from its
          next candle; signals and backtests remember the version that made them. The rules of at
          least 3 confluences and 1:3 reward to risk can be made stricter, never looser.
        </p>
      </header>
      <EngineAdmin />
    </main>
  );
}
