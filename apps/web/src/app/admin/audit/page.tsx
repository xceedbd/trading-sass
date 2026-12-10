import type { Metadata } from 'next';
import { AdminNav } from '../admin-nav';
import { AuditLog } from './audit-log';

export const metadata: Metadata = { title: 'Audit log · Admin' };

export default function AdminAuditPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <header className="flex flex-col gap-3">
        <AdminNav current="/admin/audit" />
        <h1 className="text-3xl font-bold tracking-tight">Audit log</h1>
        <p className="text-text-muted">
          Who did what, when and from where: sign-ins, security changes, broker and trading actions,
          and every admin change.
        </p>
      </header>
      <AuditLog />
    </main>
  );
}
