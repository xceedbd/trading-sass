import { FixedClock, LoggerFactory } from '@app/core';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { IpnSignature, NOWPAYMENTS_URLS, NowPaymentsGateway } from '../index.js';

/**
 * The IPN fixture follows the payload shape in the NOWPayments docs (field
 * names and types). It is not a capture from a live account: there is no
 * sandbox key yet. Swap in a real capture once one exists.
 */
const RAW_IPN = readFileSync(new URL('./fixtures/ipn-finished.json', import.meta.url), 'utf8');
const SECRET = 'test-ipn-secret';

const gateway = (fetchFn: typeof fetch = vi.fn(), sandbox = true) =>
  new NowPaymentsGateway(
    LoggerFactory.silent(),
    { apiKey: 'test-api-key', ipnSecret: SECRET, sandbox },
    { fetchFn, sleepFn: () => Promise.resolve(), clock: new FixedClock() },
  );

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('IpnSignature', () => {
  it('sorts keys recursively before signing, so key order does not matter', () => {
    const a = { b: 1, a: { d: 2, c: [{ z: 1, y: 2 }] } };
    const b = { a: { c: [{ y: 2, z: 1 }], d: 2 }, b: 1 };
    expect(JSON.stringify(IpnSignature.sortKeys(a))).toBe(
      '{"a":{"c":[{"y":2,"z":1}],"d":2},"b":1}',
    );
    expect(IpnSignature.sign(a, SECRET)).toBe(IpnSignature.sign(b, SECRET));
    expect(IpnSignature.sign(a, SECRET)).toMatch(/^[0-9a-f]{128}$/);
  });

  it('rejects missing, malformed or wrong signatures', () => {
    const payload = { a: 1 };
    const good = IpnSignature.sign(payload, SECRET);
    expect(IpnSignature.verify(payload, good, SECRET)).toBe(true);
    expect(IpnSignature.verify(payload, good.toUpperCase(), SECRET)).toBe(true);
    expect(IpnSignature.verify(payload, undefined, SECRET)).toBe(false);
    expect(IpnSignature.verify(payload, 'abc', SECRET)).toBe(false);
    expect(IpnSignature.verify(payload, IpnSignature.sign(payload, 'other'), SECRET)).toBe(false);
    expect(IpnSignature.verify({ a: 2 }, good, SECRET)).toBe(false);
  });
});

describe('NowPaymentsGateway.createInvoice', () => {
  const request = {
    orderId: 'clinv0000000000000000001',
    amountUsd: '49.00',
    payCurrency: 'usdttrc20',
    description: 'Starter plan, 30 days',
    callbackUrl: 'https://api.example.com/api/v1/billing/webhooks/nowpayments',
    successUrl: 'https://app.example.com/billing?paid=1',
    cancelUrl: 'https://app.example.com/billing',
  };

  it('posts the invoice with the API key and returns the hosted page', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      json(200, {
        id: '4522625843',
        order_id: request.orderId,
        price_amount: '49',
        invoice_url: 'https://nowpayments.io/payment/?iid=4522625843',
      }),
    );
    const created = await gateway(fetchFn).createInvoice(request);
    expect(created).toEqual({
      providerInvoiceId: '4522625843',
      paymentUrl: 'https://nowpayments.io/payment/?iid=4522625843',
    });

    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url as string).toBe(`${NOWPAYMENTS_URLS.sandbox}/invoice`);
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('x-api-key')).toBe('test-api-key');
    expect(JSON.parse(init?.body as string)).toEqual({
      price_amount: 49,
      price_currency: 'usd',
      pay_currency: 'usdttrc20',
      order_id: request.orderId,
      order_description: request.description,
      ipn_callback_url: request.callbackUrl,
      success_url: request.successUrl,
      cancel_url: request.cancelUrl,
    });
  });

  it('uses the live URL outside the sandbox', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        json(200, { id: 1, invoice_url: 'https://nowpayments.io/payment/?iid=1' }),
      );
    await gateway(fetchFn, false).createInvoice(request);
    expect(fetchFn.mock.calls[0]?.[0] as string).toBe(`${NOWPAYMENTS_URLS.live}/invoice`);
  });

  it('never retries invoice creation and reports provider errors', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(json(500, { message: 'Internal error' }));
    await expect(gateway(fetchFn).createInvoice(request)).rejects.toMatchObject({
      code: 'EXTERNAL_SERVICE_ERROR',
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('rejects an unexpected response body', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(json(200, { id: '1' }));
    await expect(gateway(fetchFn).createInvoice(request)).rejects.toMatchObject({
      code: 'EXTERNAL_SERVICE_ERROR',
    });
  });
});

describe('NowPaymentsGateway.parseNotification', () => {
  const sig = (raw: string) => IpnSignature.sign(JSON.parse(raw), SECRET);

  it('verifies and normalises a finished payment', () => {
    const n = gateway().parseNotification(RAW_IPN, { 'x-nowpayments-sig': sig(RAW_IPN) });
    expect(n).toMatchObject({
      providerPaymentId: '5077125051',
      providerInvoiceId: '4522625843',
      orderId: 'clinv0000000000000000001',
      status: 'PAID',
      providerStatus: 'finished',
      priceAmountUsd: '49',
      payCurrency: 'usdttrc20',
      payAmount: '49.123456',
      actuallyPaid: '49.123456',
      idempotencyKey: 'NOWPAYMENTS:5077125051:finished',
    });
    expect(n.payload['purchase_id']).toBe('5837122679');
  });

  it('accepts the same body with keys in another order (signature is over sorted keys)', () => {
    const reordered = JSON.stringify(
      Object.fromEntries(Object.entries(JSON.parse(RAW_IPN) as object).reverse()),
    );
    const n = gateway().parseNotification(reordered, { 'x-nowpayments-sig': sig(RAW_IPN) });
    expect(n.status).toBe('PAID');
  });

  it.each([
    ['waiting', 'WAITING'],
    ['confirming', 'CONFIRMING'],
    ['confirmed', 'CONFIRMING'],
    ['sending', 'CONFIRMING'],
    ['partially_paid', 'PARTIALLY_PAID'],
    ['failed', 'FAILED'],
    ['refunded', 'REFUNDED'],
    ['expired', 'EXPIRED'],
  ] as const)('maps payment_status %s to %s', (providerStatus, status) => {
    const raw = JSON.stringify({
      ...(JSON.parse(RAW_IPN) as object),
      payment_status: providerStatus,
    });
    const n = gateway().parseNotification(raw, { 'x-nowpayments-sig': sig(raw) });
    expect(n.status).toBe(status);
    expect(n.idempotencyKey).toBe(`NOWPAYMENTS:5077125051:${providerStatus}`);
  });

  it('refuses a tampered body, a missing signature and invalid JSON', () => {
    const tampered = RAW_IPN.replace('"finished"', '"refunded"');
    expect(() =>
      gateway().parseNotification(tampered, { 'x-nowpayments-sig': sig(RAW_IPN) }),
    ).toThrow(/invalid webhook signature/);
    expect(() => gateway().parseNotification(RAW_IPN, {})).toThrow(/invalid webhook signature/);
    expect(() => gateway().parseNotification('{oops', { 'x-nowpayments-sig': 'x' })).toThrow(
      /invalid webhook signature/,
    );
  });

  it('refuses an unknown status even when signed', () => {
    const raw = JSON.stringify({ ...(JSON.parse(RAW_IPN) as object), payment_status: 'mystery' });
    expect(() => gateway().parseNotification(raw, { 'x-nowpayments-sig': sig(raw) })).toThrow(
      /unknown payment_status/,
    );
  });
});
