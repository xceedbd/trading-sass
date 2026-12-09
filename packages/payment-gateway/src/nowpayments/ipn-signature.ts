import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * NOWPayments IPN signature: HMAC-SHA512 (hex) of the JSON body with all
 * object keys sorted recursively, keyed with the IPN secret. Sent in the
 * `x-nowpayments-sig` header.
 */
export class IpnSignature {
  static readonly HEADER = 'x-nowpayments-sig';

  static sortKeys(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((v) => IpnSignature.sortKeys(v));
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, IpnSignature.sortKeys((value as Record<string, unknown>)[k])]),
      );
    }
    return value;
  }

  static sign(payload: unknown, secret: string): string {
    return createHmac('sha512', secret)
      .update(JSON.stringify(IpnSignature.sortKeys(payload)))
      .digest('hex');
  }

  /** Constant-time check of a received signature. */
  static verify(payload: unknown, signature: string | undefined, secret: string): boolean {
    if (signature === undefined || !/^[0-9a-fA-F]{128}$/.test(signature)) return false;
    const expected = Buffer.from(IpnSignature.sign(payload, secret), 'hex');
    const received = Buffer.from(signature.toLowerCase(), 'hex');
    return received.length === expected.length && timingSafeEqual(received, expected);
  }
}
