'use client';

import { Alert, Spinner } from '@app/ui';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import type { AuthUser } from '@app/shared';
import { useSession } from '@/lib/auth/use-session';

/** Renders children only for signed-in users; others go to /login and come back. */
export function RequireAuth({
  children,
  role,
}: {
  children: (user: AuthUser) => ReactNode;
  /** Also require this role (e.g. ADMIN); others see a short notice. */
  role?: AuthUser['role'];
}) {
  const state = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (state.status === 'signed-out') {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [state.status, router, pathname]);

  if (state.status !== 'signed-in') {
    return (
      <div className="flex justify-center py-16 text-text-muted">
        <Spinner label="Loading" />
      </div>
    );
  }
  if (role !== undefined && state.user.role !== role) {
    return (
      <div className="py-16">
        <Alert tone="error" title="Not available">
          This page is for administrators only.
        </Alert>
      </div>
    );
  }
  return <>{children(state.user)}</>;
}
