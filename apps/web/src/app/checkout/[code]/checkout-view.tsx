'use client';

import { PAY_CURRENCIES, PAY_CURRENCY_LABELS, type PayCurrency } from '@app/shared';
import { Alert, Button, Card, SelectField, Spinner } from '@app/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatUsd } from '@/lib/format';

const CURRENCY_OPTIONS = PAY_CURRENCIES.map((value) => ({
  value,
  label: PAY_CURRENCY_LABELS[value],
}));

const ELIGIBILITY_HELP = {
  COUNTRY_MISSING: 'Add your country to your profile before subscribing.',
  COUNTRY_BLOCKED: 'Subscriptions are not available in your country.',
  CONSENT_REQUIRED: 'Please accept the latest Terms, Risk Disclosure and Privacy Policy.',
} as const;

export function CheckoutView() {
  const { code } = useParams<{ code: string }>();
  return <RequireAuth>{() => <Checkout code={code.toUpperCase()} />}</RequireAuth>;
}

function Checkout({ code }: { code: string }) {
  const router = useRouter();
  const [currency, setCurrency] = useState<PayCurrency>('usdttrc20');
  const plan = useQuery({ queryKey: ['plans', code], queryFn: () => api.plans.byCode(code) });
  const eligibility = useQuery({
    queryKey: ['eligibility'],
    queryFn: () => api.consents.eligibility(),
  });
  const checkout = useMutation({
    mutationFn: () => api.billing.checkout({ planCode: code, payCurrency: currency }),
    onSuccess: (invoice) => {
      router.push(`/billing/invoices/${invoice.id}`);
    },
  });

  if (plan.isPending || eligibility.isPending) return <Spinner label="Loading" />;
  if (plan.isError) {
    return (
      <Alert tone="error" title="Plan not found">
        {errorMessage(plan.error)}{' '}
        <Link href="/pricing" className="text-brand">
          See all plans
        </Link>
      </Alert>
    );
  }
  const blocked = eligibility.data?.canSubscribe === false ? eligibility.data.reasons : [];

  return (
    <Card className="flex flex-col gap-5">
      <div>
        <p className="text-sm text-text-muted">Checkout</p>
        <h1 className="text-2xl font-semibold">{plan.data.name} plan</h1>
      </div>
      <p>
        <span className="text-3xl font-bold">{formatUsd(plan.data.priceUsd)}</span>
        <span className="text-text-muted"> for {plan.data.intervalDays} days</span>
      </p>
      {blocked.length > 0 ? (
        <Alert tone="error" title="You can't subscribe yet">
          <ul className="list-disc pl-4">
            {blocked.map((reason) => (
              <li key={reason}>{ELIGIBILITY_HELP[reason]}</li>
            ))}
          </ul>
        </Alert>
      ) : (
        <>
          <SelectField
            label="Pay with"
            options={CURRENCY_OPTIONS}
            value={currency}
            onChange={(e) => {
              setCurrency(e.target.value as PayCurrency);
            }}
          />
          <p className="text-sm text-text-muted">
            You will get a USDT payment address. Send the exact amount on the network you chose.
            Your plan starts as soon as the payment is confirmed.
          </p>
          {checkout.isError && <Alert tone="error">{errorMessage(checkout.error)}</Alert>}
          <Button
            loading={checkout.isPending}
            onClick={() => {
              checkout.mutate();
            }}
            fullWidth
          >
            Continue to payment
          </Button>
        </>
      )}
    </Card>
  );
}
