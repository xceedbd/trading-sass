import type { MonitorStore } from '@app/core';

/** Boxed because tsyringe can't register `null`. */
export interface MonitorBox {
  store: MonitorStore | null;
}
