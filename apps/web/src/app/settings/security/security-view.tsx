'use client';

import type { AuthUser } from '@app/shared';
import { Badge, Card } from '@app/ui';
import { RequireAuth } from '@/components/require-auth';
import { DisableTwoFactor } from './disable-two-factor';
import { SetupTwoFactor } from './setup-two-factor';

export function SecurityView() {
  return <RequireAuth>{(user) => <TwoFactorCard user={user} />}</RequireAuth>;
}

/** Two-factor authentication (F-011 API): needed to sign in safely and to turn on auto trading. */
export function TwoFactorCard({ user }: { user: AuthUser }) {
  return (
    <Card>
      <section aria-label="Two-factor authentication" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Two-factor authentication</h2>
          <Badge tone={user.twoFactorEnabled ? 'success' : 'warning'}>
            {user.twoFactorEnabled ? 'On' : 'Off'}
          </Badge>
        </div>
        <p className="text-sm text-text-muted">
          A code from an authenticator app (Google Authenticator, Authy, 1Password…) is asked at
          sign-in and before auto trading is turned on.
        </p>
        {user.twoFactorEnabled ? <DisableTwoFactor /> : <SetupTwoFactor />}
      </section>
    </Card>
  );
}
