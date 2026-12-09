import type { SignalAlertDto } from '@app/shared';
import { Badge } from '@app/ui';
import Link from 'next/link';
import { formatDateTime, STATUS_LABELS, STYLE_LABELS } from '@/lib/signals/signal-format';

export function SignalRow({ signal, fresh = false }: { signal: SignalAlertDto; fresh?: boolean }) {
  const status = STATUS_LABELS[signal.status];
  return (
    <li data-testid={`signal-${signal.id}`}>
      <Link
        href={`/signals/${signal.id}`}
        className="flex flex-col gap-2 rounded-lg border border-border px-4 py-3 hover:border-brand sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">
            {signal.symbol}{' '}
            <span className={signal.direction === 'BUY' ? 'text-buy' : 'text-sell'}>
              {signal.direction}
            </span>{' '}
            <span className="text-sm text-text-muted">· {STYLE_LABELS[signal.style]}</span>
          </span>
          <span className="text-xs text-text-muted">
            Entry {signal.entry} · SL {signal.stopLoss} · TP {signal.takeProfitFinal} · RR 1:
            {signal.riskReward}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {fresh && <Badge tone="success">New</Badge>}
          <Badge tone={status.tone}>{status.label}</Badge>
          <span className="text-xs text-text-muted">{formatDateTime(signal.createdAt)}</span>
        </div>
      </Link>
    </li>
  );
}
