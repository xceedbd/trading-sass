'use client';

import type { InvoiceDto } from '@app/shared';
import { PAY_CURRENCIES, PAY_CURRENCY_LABELS, type PayCurrency } from '@app/shared';
import { Alert, Badge, Card, Spinner } from '@app/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { invoiceStatus, isInvoiceOpen } from '@/lib/billing/invoice-status';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatUsd } from '@/lib/format';

/** While unpaid, the status is re-checked every 10 seconds. */
export const INVOICE_POLL_MS = 10_000;

export function InvoiceView() {
  const { id } = useParams<{ id: string }>();
  return <RequireAuth>{() => <Invoice id={id} />}</RequireAuth>;
}

function Invoice({ id }: { id: string }) {
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['invoices', id],
    queryFn: () => api.billing.invoice(id),
    refetchInterval: (query) => {
      const invoice = query.state.data;
      return invoice !== undefined && isInvoiceOpen(invoice.status) ? INVOICE_POLL_MS : false;
    },
  });

  if (isPending) return <Spinner label="Loading invoice" />;
  if (isError) return <Alert tone="error">{errorMessage(error)}</Alert>;
  return <InvoiceCard invoice={data} />;
}

function currencyLabel(code: string | null): string {
  if (code === null) return '—';
  const known = (PAY_CURRENCIES as readonly string[]).includes(code);
  return known ? PAY_CURRENCY_LABELS[code as PayCurrency] : code.toUpperCase();
}

export function InvoiceCard({ invoice }: { invoice: InvoiceDto }) {
  const status = invoiceStatus(invoice.status);
  const open = isInvoiceOpen(invoice.status);
  return (
    <Card className="flex flex-col gap-5" data-testid="invoice">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-text-muted">Invoice</p>
          <h1 className="text-2xl font-semibold">{formatUsd(invoice.amountUsd)}</h1>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      <dl className="grid grid-cols-2 gap-y-2 text-sm">
        <dt className="text-text-muted">Pay with</dt>
        <dd>{currencyLabel(invoice.payCurrency)}</dd>
        <dt className="text-text-muted">Covers</dt>
        <dd>{invoice.periodDays} days</dd>
        <dt className="text-text-muted">Created</dt>
        <dd>{formatDate(invoice.createdAt)}</dd>
        {invoice.paidAt !== null && (
          <>
            <dt className="text-text-muted">Paid</dt>
            <dd>{formatDate(invoice.paidAt)}</dd>
          </>
        )}
      </dl>

      {invoice.status === 'PAID' && (
        <Alert tone="success" title="Payment received">
          Your plan is active.{' '}
          <Link href="/billing" className="text-brand">
            Go to billing
          </Link>
        </Alert>
      )}
      {invoice.status === 'PARTIALLY_PAID' && (
        <Alert tone="info">
          We received part of the payment. Send the rest from the payment page to activate your
          plan.
        </Alert>
      )}
      {(invoice.status === 'EXPIRED' || invoice.status === 'FAILED') && (
        <Alert tone="error">
          This invoice can no longer be paid.{' '}
          <Link href="/pricing" className="text-brand">
            Start a new checkout
          </Link>
        </Alert>
      )}

      {open && invoice.paymentUrl !== null && (
        <a
          href={invoice.paymentUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg bg-brand px-4 py-2 text-center text-sm font-medium text-white hover:bg-brand/90"
        >
          Pay now with USDT
        </a>
      )}
      {open && (
        <p className="text-xs text-text-muted">
          The payment page opens in a new tab. This page updates by itself once the payment is
          confirmed on the blockchain.
        </p>
      )}
    </Card>
  );
}
