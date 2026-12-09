'use client';

import type { SymbolWithMapsDto } from '@app/shared';
import { Alert, Badge, Button, Card, Spinner } from '@app/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { ADMIN_SYMBOLS_KEY } from './query-keys';
import { SymbolForm } from './symbol-form';
import { SymbolMapsEditor } from './symbol-maps-editor';

export function SymbolsAdmin() {
  return <RequireAuth role="ADMIN">{() => <SymbolsTable />}</RequireAuth>;
}

function SymbolsTable() {
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const { data, isPending, isError, error } = useQuery({
    queryKey: ADMIN_SYMBOLS_KEY,
    queryFn: () => api.symbols.listAll(),
  });

  if (isPending) return <Spinner label="Loading symbols" />;
  if (isError) return <Alert tone="error">{errorMessage(error)}</Alert>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-text-muted">
          {data.filter((s) => s.isActive).length} active of {data.length}
        </p>
        <Button
          onClick={() => {
            setAdding((v) => !v);
          }}
          variant={adding ? 'secondary' : 'primary'}
        >
          {adding ? 'Close' : 'Add symbol'}
        </Button>
      </div>
      {adding && (
        <Card>
          <h2 className="mb-4 text-lg font-semibold">New symbol</h2>
          <SymbolForm
            onDone={() => {
              setAdding(false);
            }}
          />
        </Card>
      )}
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="text-text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Symbol</th>
              <th className="px-4 py-3 font-medium">Class</th>
              <th className="px-4 py-3 font-medium">Feed name</th>
              <th className="px-4 py-3 font-medium">Pip</th>
              <th className="px-4 py-3 font-medium">Brokers</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {data.map((symbol) => (
              <SymbolRow
                key={symbol.id}
                symbol={symbol}
                open={openId === symbol.id}
                onToggle={() => {
                  setOpenId(openId === symbol.id ? null : symbol.id);
                }}
              />
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function SymbolRow({
  symbol,
  open,
  onToggle,
}: {
  symbol: SymbolWithMapsDto;
  open: boolean;
  onToggle: () => void;
}) {
  const queryClient = useQueryClient();
  const toggleActive = useMutation({
    mutationFn: () =>
      symbol.isActive
        ? api.symbols.deactivate(symbol.id)
        : api.symbols.update(symbol.id, { isActive: true }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ADMIN_SYMBOLS_KEY }),
  });

  return (
    <>
      <tr className="border-t border-border" data-testid={`symbol-${symbol.name}`}>
        <td className="px-4 py-3 font-medium">
          {symbol.name}
          {symbol.description !== null && (
            <span className="block text-xs font-normal text-text-muted">{symbol.description}</span>
          )}
        </td>
        <td className="px-4 py-3">{symbol.assetClass}</td>
        <td className="px-4 py-3 font-mono text-xs">{symbol.feedSymbol}</td>
        <td className="px-4 py-3 font-mono text-xs">{symbol.pipSize}</td>
        <td className="px-4 py-3">{symbol.maps.length}</td>
        <td className="px-4 py-3">
          <Badge tone={symbol.isActive ? 'success' : 'neutral'}>
            {symbol.isActive ? 'Active' : 'Hidden'}
          </Badge>
        </td>
        <td className="px-4 py-3 text-right">
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onToggle} aria-expanded={open}>
              {open ? 'Close' : 'Edit'}
            </Button>
            <Button
              variant="secondary"
              loading={toggleActive.isPending}
              onClick={() => {
                toggleActive.mutate();
              }}
            >
              {symbol.isActive ? 'Hide' : 'Show'}
            </Button>
          </div>
        </td>
      </tr>
      {toggleActive.isError && (
        <tr>
          <td colSpan={7} className="px-4 pb-3">
            <Alert tone="error">{errorMessage(toggleActive.error)}</Alert>
          </td>
        </tr>
      )}
      {open && (
        <tr>
          <td colSpan={7} className="bg-surface px-4 py-4">
            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="mb-3 font-medium">Details</h3>
                <SymbolForm symbol={symbol} onDone={onToggle} />
              </div>
              <div>
                <h3 className="mb-3 font-medium">Broker names</h3>
                <SymbolMapsEditor symbol={symbol} />
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
