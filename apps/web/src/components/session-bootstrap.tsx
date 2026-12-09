'use client';

import { useEffect } from 'react';
import { session } from '@/lib/api';

/** Restores the session from the refresh cookie once per page load. */
export function SessionBootstrap() {
  useEffect(() => {
    void session.restore();
  }, []);
  return null;
}
