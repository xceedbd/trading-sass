'use client';

import { USER_STATUSES, type AdminUserDto, type UserStatus } from '@app/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  SelectField,
  Spinner,
  TextField,
  type BadgeTone,
} from '@app/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { UserStatusForm } from './user-status-form';

const PAGE_SIZE = 20;
const STATUS_TONE: Record<UserStatus, BadgeTone> = {
  ACTIVE: 'success',
  PENDING_VERIFICATION: 'warning',
  SUSPENDED: 'danger',
  BANNED: 'danger',
};
const STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  ...USER_STATUSES.map((s) => ({ value: s, label: statusLabel(s) })),
];

function statusLabel(status: UserStatus): string {
  return status.replace('_', ' ').toLowerCase();
}

export function UsersAdmin() {
  return <RequireAuth role="ADMIN">{(me) => <Users meId={me.id} />}</RequireAuth>;
}

function Users({ meId }: { meId: string }) {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<UserStatus | ''>('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const users = useQuery({
    queryKey: ['admin', 'users', { q, status, page }],
    queryFn: () =>
      api.admin.users({
        page,
        pageSize: PAGE_SIZE,
        q: q === '' ? undefined : q,
        status: status === '' ? undefined : status,
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="flex flex-col gap-4">
      <form
        role="search"
        className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(search.trim());
          setPage(1);
        }}
      >
        <TextField
          label="Email or name"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
          }}
        />
        <SelectField
          label="Status"
          options={STATUS_OPTIONS}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as UserStatus | '');
            setPage(1);
          }}
        />
        <Button type="submit">Search</Button>
      </form>
      {users.isPending ? (
        <Spinner label="Loading users" />
      ) : users.isError ? (
        <Alert tone="error">{errorMessage(users.error)}</Alert>
      ) : users.data.items.length === 0 ? (
        <p className="text-text-muted">No users match.</p>
      ) : (
        <>
          <p className="text-sm text-text-muted">{users.data.meta.total} users</p>
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="text-text-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Plan</th>
                  <th className="px-4 py-3 font-medium">Accounts</th>
                  <th className="px-4 py-3 font-medium">Joined</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {users.data.items.map((u) => (
                  <UserRow
                    key={u.id}
                    user={u}
                    isMe={u.id === meId}
                    open={openId === u.id}
                    onToggle={() => {
                      setOpenId(openId === u.id ? null : u.id);
                    }}
                  />
                ))}
              </tbody>
            </table>
          </Card>
          {users.data.meta.totalPages > 1 && (
            <div className="flex items-center gap-3 text-sm">
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => {
                  setPage((p) => p - 1);
                }}
              >
                Previous
              </Button>
              <span className="text-text-muted">
                Page {page} of {users.data.meta.totalPages}
              </span>
              <Button
                variant="secondary"
                disabled={page >= users.data.meta.totalPages}
                onClick={() => {
                  setPage((p) => p + 1);
                }}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function UserRow({
  user,
  isMe,
  open,
  onToggle,
}: {
  user: AdminUserDto;
  isMe: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const manageable = !isMe && user.role !== 'ADMIN' && user.status !== 'BANNED';
  return (
    <>
      <tr className="border-t border-border" data-testid={`user-${user.email}`}>
        <td className="px-4 py-3">
          <p className="font-medium">{user.email}</p>
          <p className="text-xs text-text-muted">
            {user.name ?? 'No name'} · {user.role.toLowerCase()}
            {user.twoFactorEnabled ? ' · 2FA' : ''}
          </p>
        </td>
        <td className="px-4 py-3">
          <Badge tone={STATUS_TONE[user.status]}>{statusLabel(user.status)}</Badge>
        </td>
        <td className="px-4 py-3">
          {user.subscription === null ? (
            <span className="text-text-muted">None</span>
          ) : (
            <>
              {user.subscription.planName}
              <span className="block text-xs text-text-muted">
                {user.subscription.status.replace('_', ' ').toLowerCase()} · until{' '}
                {formatDate(user.subscription.currentPeriodEnd)}
              </span>
            </>
          )}
        </td>
        <td className="px-4 py-3">
          {user.brokerAccounts}
          <span className="block text-xs text-text-muted">
            {user.autoTradingAccounts} auto · {user.openTrades} open trades
          </span>
        </td>
        <td className="px-4 py-3">{formatDate(user.createdAt)}</td>
        <td className="px-4 py-3 text-right">
          {manageable && (
            <Button variant="secondary" onClick={onToggle}>
              {open ? 'Close' : user.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}
            </Button>
          )}
        </td>
      </tr>
      {open && manageable && (
        <tr>
          <td colSpan={6} className="px-4 pb-4">
            <UserStatusForm user={user} onDone={onToggle} />
          </td>
        </tr>
      )}
    </>
  );
}
