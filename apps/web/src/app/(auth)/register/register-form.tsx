'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { registerSchema } from '@app/shared';
import { Alert, Button, Card, CheckboxField, TextField } from '@app/ui';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { session } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { safeNextPath } from '@/lib/format';
import { optionalText } from '@/lib/forms';

export function RegisterForm() {
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get('next'), '/pricing');
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(registerSchema) });

  const onSubmit = handleSubmit(async (dto) => {
    setError(null);
    try {
      await session.register(dto);
      router.push(next);
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  return (
    <Card>
      <h1 className="text-2xl font-semibold">Create your account</h1>
      <form onSubmit={(e) => void onSubmit(e)} className="mt-6 flex flex-col gap-4" noValidate>
        {error !== null && <Alert tone="error">{error}</Alert>}
        <TextField
          label="Name (optional)"
          autoComplete="name"
          error={errors.name?.message}
          {...register('name', { setValueAs: optionalText })}
        />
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
          autoComplete="new-password"
          hint="At least 10 characters, with letters and numbers."
          error={errors.password?.message}
          {...register('password')}
        />
        <TextField
          label="Country"
          autoComplete="country"
          maxLength={2}
          placeholder="BD"
          hint="2-letter country code, e.g. BD, GB, AE."
          error={errors.country?.message}
          {...register('country')}
        />
        <div className="flex flex-col gap-2">
          <CheckboxField
            label="I accept the Terms of Service"
            error={errors.acceptTerms?.message}
            {...register('acceptTerms')}
          />
          <CheckboxField
            label="I have read the Risk Disclosure and understand trading can lose money"
            error={errors.acceptRiskDisclosure?.message}
            {...register('acceptRiskDisclosure')}
          />
          <CheckboxField
            label="I accept the Privacy Policy"
            error={errors.acceptPrivacyPolicy?.message}
            {...register('acceptPrivacyPolicy')}
          />
        </div>
        <Button type="submit" loading={isSubmitting} fullWidth>
          Create account
        </Button>
      </form>
      <p className="mt-6 text-sm text-text-muted">
        Already have an account?{' '}
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="text-brand">
          Sign in
        </Link>
      </p>
    </Card>
  );
}
