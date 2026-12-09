'use client';

import type { PlanDto } from '@app/shared';
import { Alert, Card, Spinner } from '@app/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth/use-session';
import { errorMessage } from '@/lib/errors';
import { formatUsd } from '@/lib/format';

const STYLE_LABELS: Record<PlanDto['allowedStyles'][number], string> = {
  SCALP: 'Scalping',
  DAY: 'Day trading',
  SWING: 'Swing trading',
};

export function PlanList() {
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['plans'],
    queryFn: () => api.plans.list(),
  });
  const signedIn = useSession().status === 'signed-in';

  if (isPending) return <Spinner label="Loading plans" />;
  if (isError) return <Alert tone="error">{errorMessage(error)}</Alert>;
  if (data.length === 0) return <Alert>No plans are available right now.</Alert>;

  return (
    <div className="grid gap-6 md:grid-cols-3">
      {data.map((plan) => {
        const checkout = `/checkout/${plan.code}`;
        const href = signedIn ? checkout : `/register?next=${encodeURIComponent(checkout)}`;
        return (
          <Card key={plan.id} className="flex flex-col gap-4" data-testid={`plan-${plan.code}`}>
            <div>
              <h2 className="text-lg font-semibold">{plan.name}</h2>
              {plan.description !== null && (
                <p className="mt-1 text-sm text-text-muted">{plan.description}</p>
              )}
            </div>
            <p>
              <span className="text-3xl font-bold">{formatUsd(plan.priceUsd)}</span>
              <span className="text-text-muted"> / {plan.intervalDays} days</span>
            </p>
            <ul className="flex flex-col gap-1.5 text-sm">
              <li>Up to {plan.maxSymbols} pairs</li>
              <li>
                {plan.maxBrokerAccounts} broker account{plan.maxBrokerAccounts === 1 ? '' : 's'}
              </li>
              <li>{plan.allowAutoTrading ? 'Manual and auto trading' : 'Manual trading'}</li>
              <li>{plan.allowedStyles.map((s) => STYLE_LABELS[s]).join(', ')}</li>
              {plan.trialDays > 0 && <li>{plan.trialDays}-day free trial</li>}
            </ul>
            <Link
              href={href}
              className="mt-auto rounded-lg bg-brand px-4 py-2 text-center text-sm font-medium text-white hover:bg-brand/90"
            >
              Choose {plan.name}
            </Link>
          </Card>
        );
      })}
    </div>
  );
}
