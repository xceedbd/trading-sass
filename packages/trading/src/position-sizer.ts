import { Prisma } from '@app/database';

type Dec = Prisma.Decimal;
type DecimalInput = Dec | string | number;

export interface LotRules {
  minLot: DecimalInput;
  maxLot: DecimalInput;
  lotStep: DecimalInput;
}

export interface SizingInput {
  /** Account balance in the account currency. */
  balance: DecimalInput;
  /** Risk per trade, e.g. "1.00" for 1%. */
  riskPercent: DecimalInput;
  entry: DecimalInput;
  stopLoss: DecimalInput;
  /** Units per 1.00 lot (100000 for FX, 100 for XAUUSD). */
  contractSize: DecimalInput;
  /**
   * Account-currency value of 1 unit of the quote currency (1 for USD-quoted
   * symbols on a USD account; e.g. 1/USDJPY for USDJPY). The caller converts.
   */
  quoteToAccountRate: DecimalInput;
  lot: LotRules;
}

export type SizingResult =
  | {
      ok: true;
      lot: string;
      /** Money lost if the stop is hit with this lot (account currency, 2 dp). */
      riskAmount: string;
      /** The resulting risk in % of balance (≤ the requested risk). */
      riskPercent: string;
      /** True when the lot was cut to the broker's maximum. */
      capped: boolean;
    }
  | { ok: false; reason: 'INVALID_INPUT' | 'BELOW_MIN_LOT'; minLot: string; wantedLot: string };

/**
 * Lot size from the customer's risk % (FR-23/25):
 *   lot = balance × risk% ÷ (|entry − SL| × contractSize × quoteToAccountRate)
 * rounded **down** to the lot step (CLAUDE.md §4.7), capped at the max lot.
 * A size below the broker's minimum is refused rather than rounded up, so a
 * trade never risks more than the customer chose. All maths in decimals.
 */
export class PositionSizer {
  static size(input: SizingInput): SizingResult {
    const d = (v: DecimalInput): Dec => new Prisma.Decimal(v);
    const balance = d(input.balance);
    const risk = d(input.riskPercent);
    const distance = d(input.entry).minus(d(input.stopLoss)).abs();
    const contract = d(input.contractSize);
    const rate = d(input.quoteToAccountRate);
    const minLot = d(input.lot.minLot);
    const maxLot = d(input.lot.maxLot);
    const step = d(input.lot.lotStep);

    const valuePerLot = distance.times(contract).times(rate);
    const invalid =
      !balance.greaterThan(0) ||
      !risk.greaterThan(0) ||
      !valuePerLot.greaterThan(0) ||
      !step.greaterThan(0) ||
      minLot.isNegative() ||
      maxLot.lessThan(minLot);
    if (invalid) {
      return { ok: false, reason: 'INVALID_INPUT', minLot: minLot.toFixed(), wantedLot: '0' };
    }

    const budget = balance.times(risk).div(100);
    const wanted = budget.div(valuePerLot);
    let lot = wanted.div(step).floor().times(step);
    const capped = lot.greaterThan(maxLot);
    if (capped) lot = maxLot.div(step).floor().times(step);
    if (lot.lessThan(minLot) || lot.isZero()) {
      return {
        ok: false,
        reason: 'BELOW_MIN_LOT',
        minLot: minLot.toFixed(),
        wantedLot: wanted.toDecimalPlaces(4, Prisma.Decimal.ROUND_DOWN).toFixed(),
      };
    }
    const riskAmount = lot.times(valuePerLot);
    return {
      ok: true,
      lot: lot.toFixed(PositionSizer.decimals(step)),
      riskAmount: riskAmount.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2),
      riskPercent: riskAmount
        .div(balance)
        .times(100)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN)
        .toFixed(2),
      capped,
    };
  }

  private static decimals(step: Dec): number {
    return Math.max(step.decimalPlaces(), 0);
  }
}
