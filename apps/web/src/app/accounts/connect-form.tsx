'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { connectBrokerAccountSchema } from '@app/shared';
import { Alert, Button, Card, SelectField, TextField } from '@app/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { optionalText } from '@/lib/forms';
import { BROKER_ACCOUNTS_KEY } from './query-keys';

const PLATFORMS = [
  { value: 'MT5', label: 'MetaTrader 5' },
  { value: 'MT4', label: 'MetaTrader 4' },
] as const;

type Result = { tone: 'success' | 'info'; text: string } | { tone: 'error'; text: string } | null;

/** Connect an MT account. The password is sent once and never stored by us. */
export function ConnectForm() {
  const queryClient = useQueryClient();
  const [result, setResult] = useState<Result>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(connectBrokerAccountSchema),
    defaultValues: { platform: 'MT5' as const, server: '', login: '', password: '' },
  });

  const onSubmit = handleSubmit(async (dto) => {
    setResult(null);
    try {
      const account = await api.brokerAccounts.connect(dto);
      await queryClient.invalidateQueries({ queryKey: BROKER_ACCOUNTS_KEY });
      if (account.status === 'PENDING') {
        setResult({
          tone: 'info',
          text: 'The broker is still being detected. Wait a minute, then press Connect again with the same details.',
        });
        return;
      }
      reset();
      setResult({
        tone: 'success',
        text: `Account ${account.login} connected. It is starting up now.`,
      });
    } catch (e) {
      setResult({ tone: 'error', text: errorMessage(e) });
    }
  });

  return (
    <Card>
      <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4" noValidate>
        <div>
          <h2 className="text-lg font-semibold">Connect an account</h2>
          <p className="text-sm text-text-muted">
            Use your trading (master) password to trade, or the investor password to only view. We
            pass it to the broker connection once and never store it.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Platform" options={PLATFORMS} {...register('platform')} />
          <TextField
            label="Server"
            hint="For example Exness-MT5Trial8"
            error={errors.server?.message}
            {...register('server')}
          />
          <TextField
            label="Account number"
            inputMode="numeric"
            autoComplete="off"
            error={errors.login?.message}
            {...register('login')}
          />
          <TextField
            label="Password"
            type="password"
            autoComplete="new-password"
            error={errors.password?.message}
            {...register('password')}
          />
          <TextField
            label="Name (optional)"
            error={errors.label?.message}
            {...register('label', { setValueAs: optionalText })}
          />
        </div>
        {result !== null && <Alert tone={result.tone}>{result.text}</Alert>}
        <div>
          <Button type="submit" loading={isSubmitting}>
            Connect
          </Button>
        </div>
      </form>
    </Card>
  );
}
