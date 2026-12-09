import type { Metadata } from 'next';
import { InvoiceView } from './invoice-view';

export const metadata: Metadata = { title: 'Invoice' };

export default function InvoicePage() {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <InvoiceView />
    </main>
  );
}
