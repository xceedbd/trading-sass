import type { Metadata } from 'next';
import { SignalsView } from './signals-view';

export const metadata: Metadata = { title: 'Signals' };

export default function SignalsPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Signals</h1>
      <SignalsView />
    </main>
  );
}
