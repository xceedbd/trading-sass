import type { Metadata } from 'next';
import { AlertSettingsView } from './alert-settings-view';

export const metadata: Metadata = { title: 'Alerts' };

export default function AlertSettingsPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Alerts</h1>
      <AlertSettingsView />
    </main>
  );
}
