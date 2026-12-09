import type { Metadata } from 'next';
import { MySymbolsView } from './my-symbols-view';

export const metadata: Metadata = { title: 'My pairs' };

export default function MySymbolsPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">My pairs</h1>
      <MySymbolsView />
    </main>
  );
}
