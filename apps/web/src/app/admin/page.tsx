import type { Metadata } from 'next';
import { AdminNav } from './admin-nav';
import { AdminDashboard } from './admin-dashboard';

export const metadata: Metadata = { title: 'Dashboard · Admin' };

export default function AdminDashboardPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <header className="flex flex-col gap-3">
        <AdminNav current="/admin" />
        <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
      </header>
      <AdminDashboard />
    </main>
  );
}
