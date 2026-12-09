import { useId, type InputHTMLAttributes, type Ref } from 'react';
import { cx } from './cx.js';

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | undefined;
  hint?: string;
  ref?: Ref<HTMLInputElement>;
}

/** Labelled input with an error message wired up for screen readers. */
export function TextField({ label, error, hint, id, className, ref, ...rest }: TextFieldProps) {
  const generated = useId();
  const inputId = id ?? generated;
  const describedBy =
    error !== undefined ? `${inputId}-error` : hint !== undefined ? `${inputId}-hint` : undefined;
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={inputId} className="text-sm font-medium">
        {label}
      </label>
      <input
        ref={ref}
        id={inputId}
        aria-invalid={error !== undefined || undefined}
        aria-describedby={describedBy}
        className={cx(
          'rounded-lg border bg-surface px-3 py-2 text-sm outline-none focus:border-brand',
          error === undefined ? 'border-border' : 'border-sell',
        )}
        {...rest}
      />
      {error !== undefined ? (
        <p id={`${inputId}-error`} className="text-xs text-sell">
          {error}
        </p>
      ) : (
        hint !== undefined && (
          <p id={`${inputId}-hint`} className="text-xs text-text-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}
