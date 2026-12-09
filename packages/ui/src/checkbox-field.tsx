import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { cx } from './cx.js';

export interface CheckboxFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: ReactNode;
  error?: string | undefined;
  ref?: Ref<HTMLInputElement>;
}

export function CheckboxField({ label, error, id, className, ref, ...rest }: CheckboxFieldProps) {
  const generated = useId();
  const inputId = id ?? generated;
  return (
    <div className={cx('flex flex-col gap-1', className)}>
      <div className="flex items-start gap-2">
        <input
          ref={ref}
          id={inputId}
          type="checkbox"
          aria-invalid={error !== undefined || undefined}
          aria-describedby={error === undefined ? undefined : `${inputId}-error`}
          className="mt-0.5 h-4 w-4 accent-brand"
          {...rest}
        />
        <label htmlFor={inputId} className="text-sm">
          {label}
        </label>
      </div>
      {error !== undefined && (
        <p id={`${inputId}-error`} className="text-xs text-sell">
          {error}
        </p>
      )}
    </div>
  );
}
