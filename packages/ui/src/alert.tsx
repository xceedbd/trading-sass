import type { ReactNode } from 'react';
import { cx } from './cx.js';

export type AlertTone = 'info' | 'success' | 'error';

const TONES: Record<AlertTone, string> = {
  info: 'border-brand/40 bg-brand/10',
  success: 'border-buy/40 bg-buy/10',
  error: 'border-sell/40 bg-sell/10',
};

/** Inline message. Errors are announced to screen readers immediately. */
export function Alert({
  tone = 'info',
  title,
  children,
  className,
}: {
  tone?: AlertTone;
  title?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx('rounded-lg border px-4 py-3 text-sm', TONES[tone], className)}
    >
      {title !== undefined && <p className="font-medium">{title}</p>}
      {children !== undefined && (
        <div className={cx(title !== undefined && 'mt-1')}>{children}</div>
      )}
    </div>
  );
}
