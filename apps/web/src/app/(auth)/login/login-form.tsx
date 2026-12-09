'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type LoginDto } from '@app/shared';
import { Alert, Button, Card, TextField } from '@app/ui';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { session } from '@/lib/api';
import { errorCode, errorMessage } from '@/lib/errors';
import { safeNextPath } from '@/lib/format';

export function LoginForm() {
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get('next'), '/signals');
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginDto>({ resolver: zodResolver(loginSchema) });

  const onSubmit = handleSubmit(async (dto) => {
    setError(null);
    try {
      await session.login(dto);
      router.push(next);
    } catch (e) {
      if (errorCode(e) === 'TWO_FACTOR_REQUIRED' && !needsCode) {
        setNeedsCode(true);
        return;
      }
      setError(errorMessage(e));
    }
  });

  return (
    <Card>
      <h1 className="text-2xl font-semibold">Sign in</h1>
      <form onSubmit={(e) => void onSubmit(e)} className="mt-6 flex flex-col gap-4" noValidate>
        {error !== null && <Alert tone="error">{error}</Alert>}
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        {needsCode && (
          <TextField
            label="6-digit code from your authenticator app"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            error={errors.totpCode?.message}
            {...register('totpCode', {
              setValueAs: (v: string) => (v === '' ? undefined : v.trim()),
            })}
          />
        )}
        <Button type="submit" loading={isSubmitting} fullWidth>
          Sign in
        </Button>
      </form>
      <div className="mt-6 flex justify-between text-sm text-text-muted">
        <Link href="/forgot-password" className="hover:text-text">
          Forgot password?
        </Link>
        <Link href={`/register?next=${encodeURIComponent(next)}`} className="hover:text-text">
          Create an account
        </Link>
      </div>
    </Card>
  );
}
