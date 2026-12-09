'use client';

import type { InvoiceDto, SubscriptionDto } from '@app/shared';
import { Alert, Badge, Card, Spinner } from '@app/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { invoiceStatus, subscriptionStatus } from '@/lib/billing/invoice-status';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatUsd } from '@/lib/format';

export function BillingView() {
  const returnedFromPayment = useSearchParams().get('status') === 'paid';
  return (
    <RequireAuth>
      {() => (
        <>
          {returnedFromPayment && (
            <Alert tone="success" title="Thanks for your payment">
              Your plan turns on as soon as the payment is confirmed on the blockchain. This usually
              takes a few minutes.
            </Alert>
          )}
          <SubscriptionPanel />
          <InvoicesPanel />
        </>
      )}
    </RequireAuth>
  );
}

function SubscriptionPanel() {
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['subscription'],
    queryFn: () => api.billing.subscription(),
  });
  if (isPending) return <Spinner label="Loading subscription" />;
  if (isError) return <Alert tone="error">{errorMessage(error)}</Alert>;
  return <SubscriptionCard subscription={data} />;
}

export function SubscriptionCard({ subscription }: { subscription: SubscriptionDto | null }) {
  if (subscription === null) {
    return (
      <Card data-testid="subscription">
        <h2 className="text-lg font-semibold">No plan yet</h2>
        <p className="mt-1 text-sm text-text-muted">Pick a plan to start receiving signals.</p>
        <Link href="/pricing" className="mt-4 inline-block text-sm text-brand">
          See plans
        </Link>
      </Card>
    );
  }
  const status = subscriptionStatus(subscription.status);
  return (
    <Card className="flex flex-col gap-3" data-testid="subscription">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">{subscription.plan.name} plan</h2>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      <p className="text-sm text-text-muted">
        {subscription.status === 'GRACE'
          ? `Your payment is overdue. Signals keep working until ${formatDate(subscription.graceUntil)}; auto trading is paused.`
          : subscription.status === 'EXPIRED'
            ? 'Your plan has ended. Renew to get signals again.'
            : `Renews on ${formatDate(subscription.currentPeriodEnd)}. We email a payment link a few days before.`}
      </p>
      <ul className="text-sm">
        <li>Up to {subscription.plan.maxSymbols} pairs</li>
        <li>Signals: {subscription.entitlements.signals ? 'on' : 'off'}</li>
        <li>Auto trading: {subscription.entitlements.autoTrading ? 'on' : 'off'}</li>
      </ul>
      <Link href={`/checkout/${subscription.plan.code}`} className="text-sm text-brand">
        {subscription.status === 'EXPIRED' ? 'Renew now' : 'Pay for the next period'}
      </Link>
    </Card>
  );
}

function InvoicesPanel() {
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['invoices'],
    queryFn: () => api.billing.invoices(),
  });
  if (isPending) return <Spinner label="Loading invoices" />;
  if (isError) return <Alert tone="error">{errorMessage(error)}</Alert>;
  return <InvoiceTable invoices={data} />;
}

export function InvoiceTable({ invoices }: { invoices: InvoiceDto[] }) {
  return (
    <Card>
      <h2 className="text-lg font-semibold">Invoices</h2>
      {invoices.length === 0 ? (
        <p className="mt-2 text-sm text-text-muted">No invoices yet.</p>
      ) : (
        <table className="mt-4 w-full text-left text-sm">
          <thead className="text-text-muted">
            <tr>
              <th className="py-2 font-medium">Date</th>
              <th className="py-2 font-medium">Amount</th>
              <th className="py-2 font-medium">Status</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {invoices.map((invoice) => {
              const status = invoiceStatus(invoice.status);
              return (
                <tr key={invoice.id} className="border-t border-border">
                  <td className="py-2">{formatDate(invoice.createdAt)}</td>
                  <td className="py-2">{formatUsd(invoice.amountUsd)}</td>
                  <td className="py-2">
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </td>
                  <td className="py-2 text-right">
                    <Link href={`/billing/invoices/${invoice.id}`} className="text-brand">
                      View
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}
