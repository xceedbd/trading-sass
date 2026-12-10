'use client';

import { AUDIT_ACTIONS, type AuditAction, type AuditLogDto } from '@app/shared';
import { Alert, Button, Card, SelectField, Spinner, TextField } from '@app/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

const PAGE_SIZE = 50;
const ACTION_OPTIONS = [
  { value: '', label: 'Any action' },
  ...AUDIT_ACTIONS.map((a) => ({ value: a, label: actionLabel(a) })),
];

function actionLabel(action: string): string {
  const text = action.replaceAll('_', ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "9 Dec 2026, 14:05" in the viewer's time zone. */
function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );
}

export function AuditLog() {
  return <RequireAuth role="ADMIN">{() => <Entries />}</RequireAuth>;
}

function Entries() {
  const [action, setAction] = useState<AuditAction | ''>('');
  const [actorInput, setActorInput] = useState('');
  const [actor, setActor] = useState('');
  const [page, setPage] = useState(1);
  const entries = useQuery({
    queryKey: ['admin', 'audit', { action, actor, page }],
    queryFn: () =>
      api.admin.auditLogs({
        page,
        pageSize: PAGE_SIZE,
        action: action === '' ? undefined : action,
        actor: actor === '' ? undefined : actor,
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="flex flex-col gap-4">
      <form
        role="search"
        className="grid gap-3 sm:grid-cols-[14rem_1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          setActor(actorInput.trim());
          setPage(1);
        }}
      >
        <SelectField
          label="Action"
          options={ACTION_OPTIONS}
          value={action}
          onChange={(e) => {
            setAction(e.target.value as AuditAction | '');
            setPage(1);
          }}
        />
        <TextField
          label="Who"
          placeholder="Email or user id"
          value={actorInput}
          onChange={(e) => {
            setActorInput(e.target.value);
          }}
        />
        <Button type="submit">Filter</Button>
      </form>
      {entries.isPending ? (
        <Spinner label="Loading audit log" />
      ) : entries.isError ? (
        <Alert tone="error">{errorMessage(entries.error)}</Alert>
      ) : entries.data.items.length === 0 ? (
        <p className="text-text-muted">Nothing recorded for these filters.</p>
      ) : (
        <>
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="text-text-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">When</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Who</th>
                  <th className="px-4 py-3 font-medium">On</th>
                  <th className="px-4 py-3 font-medium">IP</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {entries.data.items.map((e) => (
                  <EntryRow key={e.id} entry={e} />
                ))}
              </tbody>
            </table>
          </Card>
          {entries.data.meta.totalPages > 1 && (
            <div className="flex items-center gap-3 text-sm">
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => {
                  setPage((p) => p - 1);
                }}
              >
                Newer
              </Button>
              <span className="text-text-muted">
                Page {page} of {entries.data.meta.totalPages}
              </span>
              <Button
                variant="secondary"
                disabled={page >= entries.data.meta.totalPages}
                onClick={() => {
                  setPage((p) => p + 1);
                }}
              >
                Older
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function EntryRow({ entry }: { entry: AuditLogDto }) {
  const [open, setOpen] = useState(false);
  const hasDetails = entry.meta !== null && entry.meta !== undefined;
  return (
    <>
      <tr className="border-t border-border" data-testid={`audit-${entry.id}`}>
        <td className="whitespace-nowrap px-4 py-3">{formatTime(entry.createdAt)}</td>
        <td className="px-4 py-3">{actionLabel(entry.action)}</td>
        <td className="px-4 py-3">{entry.actor?.email ?? 'System'}</td>
        <td className="px-4 py-3">
          {entry.entity}
          {entry.entityId !== null && (
            <span className="block font-mono text-xs text-text-muted">{entry.entityId}</span>
          )}
        </td>
        <td className="px-4 py-3 font-mono text-xs">{entry.ip ?? '—'}</td>
        <td className="px-4 py-3 text-right">
          {hasDetails && (
            <Button
              variant="secondary"
              onClick={() => {
                setOpen((v) => !v);
              }}
            >
              {open ? 'Hide' : 'Details'}
            </Button>
          )}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6} className="px-4 pb-4">
            <pre className="overflow-auto rounded-lg bg-surface p-3 text-xs">
              {JSON.stringify(entry.meta, null, 2)}
            </pre>
          </td>
        </tr>
      )}
    </>
  );
}
