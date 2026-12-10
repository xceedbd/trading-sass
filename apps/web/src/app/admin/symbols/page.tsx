import type { Metadata } from 'next';
import { AdminNav } from '../admin-nav';
import { SymbolsAdmin } from './symbols-admin';

export const metadata: Metadata = { title: 'Symbols · Admin' };

export default function AdminSymbolsPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <header className="flex flex-col gap-3">
        <AdminNav current="/admin/symbols" />
        <h1 className="text-3xl font-bold tracking-tight">Symbols</h1>
        <p className="text-text-muted">
          The pairs customers can follow, and the name each broker server uses for them.
        </p>
      </header>
      <SymbolsAdmin />
    </main>
  );
}
