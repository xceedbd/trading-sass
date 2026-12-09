import type { Metadata } from 'next';
import { PlanList } from './plan-list';

export const metadata: Metadata = { title: 'Pricing' };

export default function PricingPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">Plans and pricing</h1>
        <p className="text-text-muted">
          Every plan includes signals, manual trading and auto trading. Plans differ only in how
          many pairs you can follow. Paid monthly in USDT.
        </p>
      </header>
      <PlanList />
    </main>
  );
}
