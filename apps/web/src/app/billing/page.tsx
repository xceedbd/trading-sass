import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BillingView } from './billing-view';

export const metadata: Metadata = { title: 'Billing' };

export default function BillingPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Billing</h1>
      <Suspense>
        <BillingView />
      </Suspense>
    </main>
  );
}
