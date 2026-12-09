'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { forgotPasswordSchema, type ForgotPasswordDto } from '@app/shared';
import { Alert, Button, Card, TextField } from '@app/ui';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordDto>({ resolver: zodResolver(forgotPasswordSchema) });

  const onSubmit = handleSubmit(async (dto) => {
    setError(null);
    try {
      await api.auth.forgotPassword(dto);
      setSent(true);
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  return (
    <Card>
      <h1 className="text-2xl font-semibold">Reset your password</h1>
      {sent ? (
        <Alert tone="success" className="mt-6">
          If an account exists for that email, we sent a link to reset the password.
        </Alert>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} className="mt-6 flex flex-col gap-4" noValidate>
          {error !== null && <Alert tone="error">{error}</Alert>}
          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            error={errors.email?.message}
            {...register('email')}
          />
          <Button type="submit" loading={isSubmitting} fullWidth>
            Send reset link
          </Button>
        </form>
      )}
      <p className="mt-6 text-sm">
        <Link href="/login" className="text-brand">
          Back to sign in
        </Link>
      </p>
    </Card>
  );
}
