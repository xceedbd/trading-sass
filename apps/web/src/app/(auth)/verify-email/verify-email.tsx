'use client';

import { Alert, Card, Spinner } from '@app/ui';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { api, session } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

export function VerifyEmail() {
  const token = useSearchParams().get('token') ?? '';
  const { mutate, status, error } = useMutation({
    mutationFn: (value: string) => api.auth.verifyEmail(value),
    onSuccess: (user) => {
      session.updateUser(user);
    },
  });

  useEffect(() => {
    if (token !== '') mutate(token);
  }, [token, mutate]);

  return (
    <Card>
      <h1 className="text-2xl font-semibold">Confirm your email</h1>
      <div className="mt-6">
        {token === '' ? (
          <Alert tone="error">This link is incomplete. Open the link from the email again.</Alert>
        ) : status === 'success' ? (
          <Alert tone="success">Thanks, your email address is confirmed.</Alert>
        ) : status === 'error' ? (
          <Alert tone="error">{errorMessage(error)}</Alert>
        ) : (
          <Spinner label="Confirming" />
        )}
      </div>
      <Link href="/pricing" className="mt-6 inline-block text-sm text-brand">
        Continue to plans
      </Link>
    </Card>
  );
}
