'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { disableTwoFactorSchema } from '@app/shared';
import { Alert, Button, TextField } from '@app/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { api, session } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

/** Turning 2FA off needs the password and a current code; auto trading then can't be turned on. */
export function DisableTwoFactor() {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(disableTwoFactorSchema),
    defaultValues: { code: '', password: '' },
  });

  const onSubmit = handleSubmit(async (dto) => {
    setError(null);
    try {
      session.updateUser(await api.auth.disableTwoFactor(dto));
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  if (!open) {
    return (
      <div>
        <Button
          variant="secondary"
          onClick={() => {
            setOpen(true);
          }}
        >
          Turn off two-factor
        </Button>
      </div>
    );
  }
  return (
    <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-3" noValidate>
      <p className="text-sm text-text-muted">
        Without two-factor you can&apos;t turn on auto trading. Accounts already trading keep going.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <TextField
          label="Code from the app"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          error={errors.code?.message}
          {...register('code')}
        />
      </div>
      {error !== null && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" loading={isSubmitting}>
          Turn off two-factor
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setOpen(false);
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
