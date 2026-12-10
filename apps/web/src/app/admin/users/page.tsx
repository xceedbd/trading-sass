import type { Metadata } from 'next';
import { AdminNav } from '../admin-nav';
import { UsersAdmin } from './users-admin';

export const metadata: Metadata = { title: 'Users · Admin' };

export default function AdminUsersPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <header className="flex flex-col gap-3">
        <AdminNav current="/admin/users" />
        <h1 className="text-3xl font-bold tracking-tight">Users</h1>
        <p className="text-text-muted">
          Find a customer, see their plan and accounts, and suspend or reactivate them.
        </p>
      </header>
      <UsersAdmin />
    </main>
  );
}
