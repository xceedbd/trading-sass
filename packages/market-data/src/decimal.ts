const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/** Exact comparison of decimal strings (BigInt, no floats). */
export class DecimalString {
  static compare(a: string, b: string): number {
    const [ia, ib] = DecimalString.scaled(a, b);
    return ia === ib ? 0 : ia < ib ? -1 : 1;
  }

  static max(a: string, b: string): string {
    return DecimalString.compare(a, b) >= 0 ? a : b;
  }

  static min(a: string, b: string): string {
    return DecimalString.compare(a, b) <= 0 ? a : b;
  }

  private static scaled(a: string, b: string): [bigint, bigint] {
    const pa = DecimalString.parse(a);
    const pb = DecimalString.parse(b);
    const digits = Math.max(pa.fraction.length, pb.fraction.length);
    const toInt = (p: { sign: string; whole: string; fraction: string }): bigint =>
      BigInt(`${p.sign}${p.whole}${p.fraction.padEnd(digits, '0')}`);
    return [toInt(pa), toInt(pb)];
  }

  private static parse(value: string): { sign: string; whole: string; fraction: string } {
    const match = DECIMAL.exec(value);
    if (!match) throw new Error(`Not a decimal string: "${value}"`);
    return { sign: match[1] ?? '', whole: match[2] ?? '0', fraction: match[3] ?? '' };
  }
}
