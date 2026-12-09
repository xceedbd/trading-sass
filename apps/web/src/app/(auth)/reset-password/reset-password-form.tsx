'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { passwordSchema } from '@app/shared';
import { Alert, Button, Card, TextField } from '@app/ui';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

const formSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ['confirm'],
    error: 'The passwords do not match',
  });

export function ResetPasswordForm() {
  const token = useSearchParams().get('token') ?? '';
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(formSchema) });

  const onSubmit = handleSubmit(async ({ password }) => {
    setError(null);
    try {
      await api.auth.resetPassword({ token, password });
      setDone(true);
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  if (token === '') {
    return (
      <Card>
        <Alert tone="error" title="This link is incomplete">
          Open the link from the email again, or ask for a new one.
        </Alert>
        <Link href="/forgot-password" className="mt-4 inline-block text-sm text-brand">
          Send a new link
        </Link>
      </Card>
    );
  }

  return (
    <Card>
      <h1 className="text-2xl font-semibold">Choose a new password</h1>
      {done ? (
        <div className="mt-6 flex flex-col gap-4">
          <Alert tone="success">Your password was changed. Other devices were signed out.</Alert>
          <Link href="/login" className="text-sm text-brand">
            Sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} className="mt-6 flex flex-col gap-4" noValidate>
          {error !== null && <Alert tone="error">{error}</Alert>}
          <TextField
            label="New password"
            type="password"
            autoComplete="new-password"
            error={errors.password?.message}
            {...register('password')}
          />
          <TextField
            label="Repeat the password"
            type="password"
            autoComplete="new-password"
            error={errors.confirm?.message}
            {...register('confirm')}
          />
          <Button type="submit" loading={isSubmitting} fullWidth>
            Save password
          </Button>
        </form>
      )}
    </Card>
  );
}
