import { describe, expect, it } from 'vitest';
import { invoiceStatus, isInvoiceOpen, subscriptionStatus } from '@/lib/billing/invoice-status';
import { ApiClientError } from '@/lib/api/api-client';
import { groupSecret } from '@/lib/auth/two-factor';
import { errorCode, errorMessage } from '@/lib/errors';
import { formatUsd, safeNextPath } from '@/lib/format';

describe('format helpers', () => {
  it('formats decimal strings as dollars without float maths', () => {
    expect(formatUsd('49.00')).toBe('$49.00');
    expect(formatUsd('1234567.5')).toBe('$1,234,567.50');
    expect(formatUsd('199')).toBe('$199.00');
  });

  it('only allows same-site redirect paths', () => {
    expect(safeNextPath('/checkout/PRO', '/x')).toBe('/checkout/PRO');
    expect(safeNextPath('//evil.example', '/x')).toBe('/x');
    expect(safeNextPath('https://evil.example', '/x')).toBe('/x');
    expect(safeNextPath(null, '/x')).toBe('/x');
  });
});

describe('billing status helpers', () => {
  it('knows which invoices can still be paid', () => {
    expect(isInvoiceOpen('WAITING')).toBe(true);
    expect(isInvoiceOpen('PARTIALLY_PAID')).toBe(true);
    expect(isInvoiceOpen('PAID')).toBe(false);
    expect(isInvoiceOpen('EXPIRED')).toBe(false);
    expect(invoiceStatus('PAID')).toEqual({ label: 'Paid', tone: 'success' });
    expect(subscriptionStatus('GRACE').label).toBe('Payment overdue');
  });
});

describe('errors', () => {
  it('shows server messages and hides unexpected errors', () => {
    const apiError = new ApiClientError(503, 'PAYMENTS_UNAVAILABLE', 'Not available yet');
    expect(errorMessage(apiError)).toBe('Not available yet');
    expect(errorCode(apiError)).toBe('PAYMENTS_UNAVAILABLE');
    expect(errorMessage(new Error('stack trace'))).toBe('Something went wrong. Please try again.');
  });
});

describe('form value helpers', () => {
  it('accept default values that are already numbers or null', async () => {
    const { optionalNumber, optionalText } = await import('@/lib/forms');
    expect(optionalNumber(5)).toBe(5);
    expect(optionalNumber(' 7 ')).toBe(7);
    expect(optionalNumber('')).toBeUndefined();
    expect(optionalNumber(null)).toBeUndefined();
    expect(optionalText(null)).toBeUndefined();
    expect(optionalText('  ')).toBeUndefined();
    expect(optionalText('Gold')).toBe('Gold');
  });
});

describe('groupSecret', () => {
  it('groups a 2FA secret in fours for typing', () => {
    expect(groupSecret('JBSWY3DPEHPK3PXPAB')).toBe('JBSW Y3DP EHPK 3PXP AB');
    expect(groupSecret('')).toBe('');
  });
});
