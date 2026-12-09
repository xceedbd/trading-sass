import type { InvoiceDto, SubscriptionDto } from '@app/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InvoiceTable, SubscriptionCard } from '@/app/billing/billing-view';
import { InvoiceCard } from '@/app/billing/invoices/[id]/invoice-view';

const invoice = (over: Partial<InvoiceDto> = {}): InvoiceDto => ({
  id: 'inv1',
  planId: 'p1',
  status: 'WAITING',
  amountUsd: '49.00',
  payCurrency: 'usdttrc20',
  paymentUrl: 'https://pay.example/1',
  periodDays: 30,
  createdAt: '2026-12-09T12:00:00.000Z',
  paidAt: null,
  ...over,
});

const subscription = (status: SubscriptionDto['status']): SubscriptionDto => ({
  id: 's1',
  status,
  plan: {
    id: 'p1',
    code: 'STARTER',
    name: 'Starter',
    description: null,
    priceUsd: '49.00',
    intervalDays: 30,
    maxSymbols: 5,
    maxBrokerAccounts: 1,
    allowAutoTrading: true,
    allowedStyles: ['SCALP', 'DAY', 'SWING'],
    trialDays: 0,
    sortOrder: 1,
    isActive: true,
  },
  currentPeriodStart: '2026-12-09T00:00:00.000Z',
  currentPeriodEnd: '2027-01-08T00:00:00.000Z',
  graceUntil: null,
  entitlements: { signals: status !== 'EXPIRED', autoTrading: status === 'ACTIVE' },
});

describe('invoice card', () => {
  it('an open invoice links to the payment page in a new tab', () => {
    const html = renderToStaticMarkup(<InvoiceCard invoice={invoice()} />);
    expect(html).toContain('$49.00');
    expect(html).toContain('Waiting for payment');
    expect(html).toContain('USDT on Tron (TRC-20)');
    expect(html).toContain('href="https://pay.example/1"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('a paid invoice confirms the plan and hides the pay button', () => {
    const html = renderToStaticMarkup(
      <InvoiceCard invoice={invoice({ status: 'PAID', paidAt: '2026-12-09T12:10:00.000Z' })} />,
    );
    expect(html).toContain('Payment received');
    expect(html).not.toContain('Pay now');
  });

  it('an expired invoice points to a new checkout', () => {
    const html = renderToStaticMarkup(<InvoiceCard invoice={invoice({ status: 'EXPIRED' })} />);
    expect(html).toContain('can no longer be paid');
    expect(html).not.toContain('Pay now');
  });
});

describe('billing page parts', () => {
  it('shows the plan, entitlements and a grace warning', () => {
    const active = renderToStaticMarkup(<SubscriptionCard subscription={subscription('ACTIVE')} />);
    expect(active).toContain('Starter plan');
    expect(active).toContain('Auto trading: on');
    const grace = renderToStaticMarkup(<SubscriptionCard subscription={subscription('GRACE')} />);
    expect(grace).toContain('auto trading is paused');
    expect(renderToStaticMarkup(<SubscriptionCard subscription={null} />)).toContain('No plan yet');
  });

  it('lists invoices with a link to each', () => {
    const html = renderToStaticMarkup(<InvoiceTable invoices={[invoice()]} />);
    expect(html).toContain('href="/billing/invoices/inv1"');
    expect(renderToStaticMarkup(<InvoiceTable invoices={[]} />)).toContain('No invoices yet');
  });
});
