import type { Metadata } from 'next';
import { RiskView } from './risk-view';

export const metadata: Metadata = { title: 'Risk settings' };

export default function RiskPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Risk settings</h1>
      <RiskView />
    </main>
  );
}
