import { EngineError } from './errors.js';

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * Converts decimal price strings to integer "points" (price × 10^digits) and
 * back. Inside the engine all price comparisons and differences use these
 * exact integers, so no float rounding ever touches a price (CLAUDE.md §4.7).
 * Derived statistics such as ATR are averages of points; they are only used
 * as thresholds and never become a price.
 */
export class PriceScale {
  private constructor(readonly digits: number) {}

  static of(digits: number): PriceScale {
    if (!Number.isInteger(digits) || digits < 0 || digits > 10) {
      throw new EngineError(
        'ENGINE_INVALID_INPUT',
        `digits must be an integer 0–10, got ${String(digits)}`,
      );
    }
    return new PriceScale(digits);
  }

  toPoints(price: string): number {
    const match = DECIMAL.exec(price.trim());
    if (!match) throw new EngineError('ENGINE_INVALID_INPUT', `Not a decimal price: "${price}"`);
    const [, sign = '', whole = '0', fraction = ''] = match;
    const trimmed = fraction.replace(/0+$/, '');
    if (trimmed.length > this.digits) {
      throw new EngineError(
        'ENGINE_INVALID_INPUT',
        `Price "${price}" has more than ${String(this.digits)} decimals`,
      );
    }
    const points = Number(`${sign}${whole}${trimmed.padEnd(this.digits, '0')}`);
    if (!Number.isSafeInteger(points)) {
      throw new EngineError('ENGINE_INVALID_INPUT', `Price "${price}" is out of range`);
    }
    return points === 0 ? 0 : points;
  }

  toPrice(points: number): string {
    if (!Number.isSafeInteger(points)) {
      throw new EngineError(
        'ENGINE_INVALID_INPUT',
        `Points must be a safe integer, got ${String(points)}`,
      );
    }
    const negative = points < 0;
    const digits = Math.abs(points)
      .toString()
      .padStart(this.digits + 1, '0');
    const whole = digits.slice(0, digits.length - this.digits);
    const fraction = digits.slice(digits.length - this.digits);
    const body = this.digits === 0 ? whole : `${whole}.${fraction}`;
    return negative ? `-${body}` : body;
  }
}
