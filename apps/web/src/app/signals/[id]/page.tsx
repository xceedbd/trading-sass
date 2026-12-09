import type { Metadata } from 'next';
import { SignalDetailView } from './signal-detail-view';

export const metadata: Metadata = { title: 'Signal' };

export default function SignalPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <SignalDetailView />
    </main>
  );
}
