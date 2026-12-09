'use client';

import { Alert, Button } from '@app/ui';
import { useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth/use-session';
import { errorMessage } from '@/lib/errors';

/** Reminds signed-in users to confirm their email, with a resend button. */
export function EmailVerificationBanner() {
  const state = useSession();
  const resend = useMutation({ mutationFn: () => api.auth.resendVerification() });
  if (state.status !== 'signed-in' || state.user.emailVerified) return null;

  return (
    <div className="mx-auto max-w-5xl px-6 pt-4">
      <Alert tone="info" title="Please confirm your email address">
        <p>We sent a link to {state.user.email}.</p>
        <div className="mt-2 flex items-center gap-3">
          <Button
            variant="secondary"
            loading={resend.isPending}
            disabled={resend.isSuccess}
            onClick={() => {
              resend.mutate();
            }}
          >
            {resend.isSuccess ? 'Email sent' : 'Send it again'}
          </Button>
          {resend.isError && <span className="text-sell">{errorMessage(resend.error)}</span>}
        </div>
      </Alert>
    </div>
  );
}
