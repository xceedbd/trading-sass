/**
 * `setValueAs` helpers for react-hook-form. They also receive default values,
 * which may already be numbers or null, so they must not assume a string.
 */
export function optionalNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return value;
  const text = typeof value === 'string' ? value.trim() : '';
  return text === '' ? undefined : Number(text);
}

export function optionalText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.trim() === '' ? undefined : value;
}
