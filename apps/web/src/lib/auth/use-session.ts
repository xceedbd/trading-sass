'use client';

import { useSyncExternalStore } from 'react';
import { session } from '../api';
import type { SessionState } from './session-manager';

const SERVER_STATE: SessionState = { status: 'loading' };

/** Current session; re-renders when the user signs in or out. */
export function useSession(): SessionState {
  return useSyncExternalStore(session.subscribe, session.getSnapshot, () => SERVER_STATE);
}
