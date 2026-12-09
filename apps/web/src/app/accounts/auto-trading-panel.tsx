'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { autoTradingUpdateSchema, type BrokerAccountDto } from '@app/shared';
import { Alert, Button, CheckboxField, TextField } from '@app/ui';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth/use-session';
import { errorMessage } from '@/lib/errors';
import { BROKER_ACCOUNTS_KEY } from './query-keys';

/** Form for the "turn on" variant of the shared schema (the checkbox starts unticked). */
const turnOn = autoTradingUpdateSchema.options[0].shape;
const turnOnSchema = z.object({
  code: turnOn.code,
  acceptRisk: z.boolean().refine((v) => v, 'Accept the auto-trading risk terms to continue'),
});

/** Per-account auto trading switch (F-037): on needs a 2FA code and the risk terms. */
export function AutoTradingPanel({ account }: { account: BrokerAccountDto }) {
  const [opening, setOpening] = useState(false);
  const state = useSession();
  const twoFactorOn = state.status === 'signed-in' && state.user.twoFactorEnabled;

  if (account.accessType !== 'TRADING') {
    return (
      <p className="text-sm text-text-muted">
        Auto trading needs the trading (master) password. This account is connected for viewing
        only.
      </p>
    );
  }
  if (account.autoTradeEnabled) return <TurnOff account={account} />;
  if (!twoFactorOn) {
    return (
      <p className="text-sm text-text-muted">
        Auto trading is off. To turn it on, first{' '}
        <Link href="/settings/security" className="underline">
          set up two-factor authentication
        </Link>
        .
      </p>
    );
  }
  if (!opening) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-text-muted">Auto trading is off for this account.</p>
        <Button
          variant="secondary"
          onClick={() => {
            setOpening(true);
          }}
        >
          Turn on auto trading
        </Button>
      </div>
    );
  }
  return (
    <TurnOnForm
      account={account}
      onCancel={() => {
        setOpening(false);
      }}
    />
  );
}

function TurnOff({ account }: { account: BrokerAccountDto }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turnOff = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.brokerAccounts.setAutoTrading(account.id, { enabled: false });
      await queryClient.invalidateQueries({ queryKey: BROKER_ACCOUNTS_KEY });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm font-medium text-buy">
          Auto trading is on: new signals on your pairs are traded with your{' '}
          <Link href="/risk" className="underline">
            risk settings
          </Link>
          .
        </p>
        <Button variant="secondary" loading={busy} onClick={() => void turnOff()}>
          Turn off auto trading
        </Button>
      </div>
      {error !== null && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

function TurnOnForm({ account, onCancel }: { account: BrokerAccountDto; onCancel: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(turnOnSchema),
    defaultValues: { code: '', acceptRisk: false },
  });

  const onSubmit = handleSubmit(async ({ code }) => {
    setError(null);
    try {
      await api.brokerAccounts.setAutoTrading(account.id, {
        enabled: true,
        code,
        acceptRisk: true,
      });
      await queryClient.invalidateQueries({ queryKey: BROKER_ACCOUNTS_KEY });
      onCancel(); // done: after a later "turn off" the button shows again, not this form
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  return (
    <form
      onSubmit={(e) => void onSubmit(e)}
      className="flex flex-col gap-3 rounded-lg border border-border p-4"
      noValidate
    >
      <h3 className="font-semibold">Turn on auto trading</h3>
      <p className="text-sm text-text-muted">
        Orders are placed for you on every new signal of your pairs and styles, sized by your risk
        per trade, and stop for the day when your daily loss limit is reached.
        {!account.isDemo && ' This is a real-money account.'}
      </p>
      <CheckboxField
        label="I understand trading is risky, losses can exceed my expectations, and past signals don't promise future results."
        error={errors.acceptRisk?.message}
        {...register('acceptRisk')}
      />
      <TextField
        label="Two-factor code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        className="max-w-48"
        error={errors.code?.message}
        {...register('code')}
      />
      {error !== null && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" loading={isSubmitting}>
          Start auto trading
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
