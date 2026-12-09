import type { HTMLAttributes } from 'react';
import { cx } from './cx.js';

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cx('rounded-xl border border-border bg-surface-raised p-6', className)}
      {...rest}
    />
  );
}
