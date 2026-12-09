'use client';

import type { MySymbolsDto, SymbolDto, TradingStyle } from '@app/shared';
import { Alert, Badge, Button, Card, CheckboxField, Spinner } from '@app/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import {
  fromMine,
  toggleStyle,
  togglePair,
  toUpdate,
  type Selection,
} from '@/lib/symbols/selection';

const STYLE_LABELS: Record<TradingStyle, string> = {
  SCALP: 'Scalping',
  DAY: 'Day trading',
  SWING: 'Swing',
};

export function MySymbolsView() {
  return <RequireAuth>{() => <MySymbolsLoader />}</RequireAuth>;
}

function MySymbolsLoader() {
  const mine = useQuery({ queryKey: ['my-symbols'], queryFn: () => api.mySymbols.mine() });
  const symbols = useQuery({ queryKey: ['symbols'], queryFn: () => api.symbols.list() });
  if (mine.isPending || symbols.isPending) return <Spinner label="Loading pairs" />;
  if (mine.isError) return <Alert tone="error">{errorMessage(mine.error)}</Alert>;
  if (symbols.isError) return <Alert tone="error">{errorMessage(symbols.error)}</Alert>;
  return <PairPicker mine={mine.data} symbols={symbols.data} />;
}

export function PairPicker({ mine, symbols }: { mine: MySymbolsDto; symbols: SymbolDto[] }) {
  const queryClient = useQueryClient();
  const [selection, setSelection] = useState<Selection>(() => fromMine(mine));
  const save = useMutation({
    mutationFn: () => api.mySymbols.replace(toUpdate(selection)),
    onSuccess: (saved) => {
      setSelection(fromMine(saved));
      queryClient.setQueryData(['my-symbols'], saved);
    },
  });

  if (!mine.active || mine.plan === null) {
    return (
      <Card data-testid="no-plan">
        <h2 className="text-lg font-semibold">No active plan</h2>
        <p className="mt-1 text-sm text-text-muted">
          Choose a plan to pick the pairs you want signals for.
        </p>
        <Link href="/pricing" className="mt-4 inline-block text-sm text-brand">
          See plans
        </Link>
      </Card>
    );
  }
  const { plan } = mine;
  const full = selection.size >= plan.maxSymbols;

  return (
    <div className="flex flex-col gap-4">
      {mine.mustChoose && (
        <Alert tone="info" title="Choose which pairs to keep">
          Your {plan.name} plan includes {plan.maxSymbols} pairs, but you follow{' '}
          {mine.symbols.length}. Only the first {plan.maxSymbols} get signals until you save a
          selection that fits.
        </Alert>
      )}
      <p className="text-sm text-text-muted" data-testid="pair-count">
        {selection.size} of {plan.maxSymbols} pairs chosen
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {symbols.map((symbol) => {
          const styles = selection.get(symbol.id);
          const chosen = styles !== undefined;
          return (
            <Card
              key={symbol.id}
              className="flex flex-col gap-3"
              data-testid={`pair-${symbol.name}`}
            >
              <div className="flex items-center justify-between gap-2">
                <CheckboxField
                  label={<span className="font-medium">{symbol.name}</span>}
                  checked={chosen}
                  disabled={!chosen && full}
                  onChange={() => {
                    setSelection((s) =>
                      togglePair(s, symbol.id, plan.maxSymbols, plan.allowedStyles),
                    );
                  }}
                />
                {symbol.description !== null && (
                  <span className="text-xs text-text-muted">{symbol.description}</span>
                )}
              </div>
              {chosen && (
                <div className="flex flex-wrap gap-4 pl-6">
                  {plan.allowedStyles.map((style) => (
                    <CheckboxField
                      key={style}
                      label={STYLE_LABELS[style]}
                      checked={styles.includes(style)}
                      onChange={() => {
                        setSelection((s) => toggleStyle(s, symbol.id, style));
                      }}
                    />
                  ))}
                </div>
              )}
              {mine.symbols.some((s) => s.symbolId === symbol.id && !s.entitled) && (
                <Badge tone="warning">No signals: over your plan limit</Badge>
              )}
            </Card>
          );
        })}
      </div>
      {save.isError && <Alert tone="error">{errorMessage(save.error)}</Alert>}
      {save.isSuccess && <Alert tone="success">Saved. Signals follow your new selection.</Alert>}
      <div>
        <Button
          onClick={() => {
            save.mutate();
          }}
          disabled={save.isPending}
        >
          {save.isPending ? 'Saving…' : 'Save pairs'}
        </Button>
      </div>
    </div>
  );
}
