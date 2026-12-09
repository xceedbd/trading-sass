'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  manualTradeSchema,
  type SignalDetailDto,
  type TradeDto,
  type TradePreviewDto,
} from '@app/shared';
import { Alert, Button, SelectField, Spinner, TextField } from '@app/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import {
  accountLabel,
  keepKeyAfter,
  lotHint,
  ticketDefaults,
  tradableAccounts,
} from '@/lib/trades/trade-ticket';

const ORDER_TYPES = [
  { value: 'MARKET', label: 'Market (now)' },
  { value: 'LIMIT', label: 'Limit (at entry)' },
  { value: 'STOP', label: 'Stop (at entry)' },
] as const;

/** Trade a signal by hand (FR-23): pick an account, check the pre-filled ticket, send. */
export function TradeTicket({ signal }: { signal: SignalDetailDto }) {
  const accounts = useQuery({
    queryKey: ['broker-accounts'],
    queryFn: () => api.brokerAccounts.list(),
  });
  const [accountId, setAccountId] = useState<string | null>(null);

  if (accounts.isPending) return <Spinner label="Loading broker accounts" />;
  if (accounts.isError) return <Alert tone="error">{errorMessage(accounts.error)}</Alert>;
  const usable = tradableAccounts(accounts.data);
  if (usable.length === 0) {
    return (
      <p className="text-sm text-text-muted">
        Connect an MT4/MT5 account with its master password to trade signals from here.
      </p>
    );
  }
  const selected = accountId ?? usable[0]?.id ?? '';
  return (
    <div className="flex flex-col gap-4">
      <SelectField
        label="Broker account"
        value={selected}
        onChange={(e) => {
          setAccountId(e.target.value);
        }}
        options={usable.map((a) => ({ value: a.id, label: accountLabel(a) }))}
      />
      <TicketLoader key={selected} signalId={signal.id} accountId={selected} />
    </div>
  );
}

function TicketLoader({ signalId, accountId }: { signalId: string; accountId: string }) {
  const preview = useQuery({
    queryKey: ['trade-preview', signalId, accountId],
    queryFn: () => api.trades.preview(signalId, accountId),
    staleTime: 0,
  });
  if (preview.isPending) return <Spinner label="Preparing the ticket" />;
  if (preview.isError) return <Alert tone="error">{errorMessage(preview.error)}</Alert>;
  return <TicketForm preview={preview.data} />;
}

export function TicketForm({ preview }: { preview: TradePreviewDto }) {
  const [result, setResult] = useState<
    { ok: true; trade: TradeDto } | { ok: false; message: string } | null
  >(null);
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(manualTradeSchema),
    defaultValues: ticketDefaults(preview, crypto.randomUUID()),
  });

  // Fields the customer can't edit; if they fail, the ticket itself is stale.
  const hiddenInvalid =
    errors.brokerAccountId !== undefined ||
    errors.signalId !== undefined ||
    errors.symbolId !== undefined ||
    errors.idempotencyKey !== undefined;

  const onSubmit = handleSubmit(async (dto) => {
    setResult(null);
    try {
      const trade = await api.trades.place(dto);
      setResult({ ok: true, trade });
      setValue('idempotencyKey', crypto.randomUUID());
    } catch (e) {
      setResult({ ok: false, message: errorMessage(e) });
      if (!keepKeyAfter(e)) setValue('idempotencyKey', crypto.randomUUID());
    }
  });

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4" noValidate>
      <p className="text-sm text-text-muted">
        {preview.brokerSymbol} · bid {preview.price.bid} / ask {preview.price.ask} · balance{' '}
        {preview.balance} {preview.currency}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Order type" options={ORDER_TYPES} {...register('orderType')} />
        <TextField
          label="Lot"
          inputMode="decimal"
          hint={lotHint(preview)}
          error={errors.lot?.message}
          {...register('lot')}
        />
        <TextField
          label="Entry"
          inputMode="decimal"
          error={errors.entry?.message}
          {...register('entry')}
        />
        <TextField
          label="Stop loss"
          inputMode="decimal"
          error={errors.stopLoss?.message}
          {...register('stopLoss')}
        />
        <TextField
          label="Take profit"
          inputMode="decimal"
          error={errors.takeProfit?.message}
          {...register('takeProfit')}
        />
      </div>
      <p className="text-xs text-text-muted">
        Lot {preview.lotRules.minLot}–{preview.lotRules.maxLot}, step {preview.lotRules.lotStep}.
        TP1 at {preview.takeProfit1} (1:2) is where the signal takes half off.
      </p>
      {result?.ok === true && (
        <Alert tone="success">
          Order sent: {result.trade.direction} {result.trade.lot} {result.trade.symbol} ·{' '}
          {result.trade.status === 'FAILED'
            ? 'not confirmed, check your terminal'
            : result.trade.status.toLowerCase()}
          .{' '}
          <Link href="/signals" className="underline">
            Back to signals
          </Link>
        </Alert>
      )}
      {result?.ok === false && <Alert tone="error">{result.message}</Alert>}
      {hiddenInvalid && (
        <Alert tone="error">This ticket is out of date. Reload the page and try again.</Alert>
      )}
      <Button type="submit" loading={isSubmitting}>
        Send {preview.direction === 'BUY' ? 'buy' : 'sell'} order
      </Button>
    </form>
  );
}
