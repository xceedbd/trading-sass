import type { Metadata } from 'next';
import { SecurityView } from './security-view';

export const metadata: Metadata = { title: 'Security' };

export default function SecurityPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Security</h1>
      <SecurityView />
    </main>
  );
}
