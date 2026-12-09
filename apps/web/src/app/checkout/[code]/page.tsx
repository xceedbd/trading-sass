import type { Metadata } from 'next';
import { CheckoutView } from './checkout-view';

export const metadata: Metadata = { title: 'Checkout' };

export default function CheckoutPage() {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <CheckoutView />
    </main>
  );
}
