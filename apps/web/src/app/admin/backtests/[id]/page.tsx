import type { Metadata } from 'next';
import { AdminNav } from '../../admin-nav';
import { BacktestDetail } from './backtest-detail';

export const metadata: Metadata = { title: 'Backtest · Admin' };

export default function AdminBacktestPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <AdminNav current="/admin/backtests" />
      <BacktestDetail />
    </main>
  );
}
