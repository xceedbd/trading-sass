'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Small badge showing whether the API and its dependencies are up. */
export function ApiStatus() {
  const { data, isPending, isError } = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => api.health.getHealth(signal),
  });

  const label = isPending
    ? 'Checking…'
    : isError
      ? 'API offline'
      : data.status === 'ok'
        ? 'All systems up'
        : 'Degraded';
  const color = isPending
    ? 'bg-text-muted'
    : isError || data.status !== 'ok'
      ? 'bg-sell'
      : 'bg-buy';

  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1 text-xs text-text-muted">
      <span className={`h-2 w-2 rounded-full ${color}`} aria-hidden />
      {label}
    </span>
  );
}
