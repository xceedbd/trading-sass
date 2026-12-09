'use client';

import { Button } from '@app/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { session } from '@/lib/api';
import { useSession } from '@/lib/auth/use-session';
import { publicConfig } from '@/lib/config';

export function SiteHeader() {
  const state = useSession();
  const router = useRouter();

  const signOut = async () => {
    await session.logout();
    router.push('/');
  };

  return (
    <header className="border-b border-border">
      <nav className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-4">
        <Link href="/" className="font-semibold">
          {publicConfig.appName}
        </Link>
        <div className="flex items-center gap-4 text-sm">
          <Link href="/pricing" className="text-text-muted hover:text-text">
            Pricing
          </Link>
          {state.status === 'signed-in' ? (
            <>
              <Link href="/signals" className="text-text-muted hover:text-text">
                Signals
              </Link>
              <Link href="/symbols" className="text-text-muted hover:text-text">
                My pairs
              </Link>
              <Link href="/trades" className="text-text-muted hover:text-text">
                Trades
              </Link>
              <Link href="/accounts" className="text-text-muted hover:text-text">
                Accounts
              </Link>
              <Link href="/risk" className="text-text-muted hover:text-text">
                Risk
              </Link>
              <Link href="/settings/alerts" className="text-text-muted hover:text-text">
                Alerts
              </Link>
              <Link href="/settings/security" className="text-text-muted hover:text-text">
                Security
              </Link>
              <Link href="/billing" className="text-text-muted hover:text-text">
                Billing
              </Link>
              {state.user.role === 'ADMIN' && (
                <Link href="/admin/symbols" className="text-text-muted hover:text-text">
                  Admin
                </Link>
              )}
              <span className="hidden text-text-muted sm:inline">{state.user.email}</span>
              <Button variant="secondary" onClick={() => void signOut()}>
                Sign out
              </Button>
            </>
          ) : (
            state.status === 'signed-out' && (
              <>
                <Link href="/login" className="text-text-muted hover:text-text">
                  Sign in
                </Link>
                <Link
                  href="/register"
                  className="rounded-lg bg-brand px-4 py-2 font-medium text-white hover:bg-brand/90"
                >
                  Create account
                </Link>
              </>
            )
          )}
        </div>
      </nav>
    </header>
  );
}
