/**
 * Grounding check for AI text (F-029): every number in the text must be a
 * number that appears in the signal facts (or one of the fixed rule numbers),
 * so the explanation can never introduce a price the engine did not produce.
 * One- or two-digit integers glued to letters (`H4`, `M15`, `4H`) are
 * timeframe labels; any other number counts even next to letters (`117.0pips`).
 */
export class PriceGuard {
  /** Rule numbers the text may always use: 1:2 partial, 1:3 minimum RR, 50% close, 3 confluences. */
  static readonly RULE_NUMBERS: readonly string[] = ['1', '2', '3', '50', '100'];

  private static readonly NUMBER = /(?<![\d.,])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?!\d)/g;
  private static readonly LETTER = /\p{L}/u;

  private readonly allowed: Set<string>;

  constructor(facts: unknown) {
    this.allowed = new Set(PriceGuard.RULE_NUMBERS);
    PriceGuard.collect(facts, this.allowed);
  }

  /** Numbers in `text` that are not in the facts, as written; empty = grounded. */
  strays(text: string): string[] {
    const out: string[] = [];
    for (const match of text.matchAll(PriceGuard.NUMBER)) {
      const raw = match[0];
      if (PriceGuard.isTimeframeLabel(text, raw, match.index)) continue;
      if (!this.allowed.has(PriceGuard.canonical(raw)) && !out.includes(raw)) out.push(raw);
    }
    return out;
  }

  private static isTimeframeLabel(text: string, raw: string, index: number): boolean {
    if (!/^\d{1,2}$/.test(raw)) return false;
    const before = text.charAt(index - 1);
    const after = text.charAt(index + raw.length);
    return PriceGuard.LETTER.test(before) || PriceGuard.LETTER.test(after);
  }

  /** `"1,234.5000"` → `"1234.5"`, `"007"` → `"7"`, `"2."` → `"2"`. */
  static canonical(raw: string): string {
    const plain = raw.replace(/,/g, '').replace(/^[+-]/, '');
    const [intPart = '0', frac = ''] = plain.split('.');
    const int = intPart.replace(/^0+(?=\d)/, '');
    const fraction = frac.replace(/0+$/, '');
    return fraction === '' ? int : `${int}.${fraction}`;
  }

  private static collect(value: unknown, into: Set<string>): void {
    if (typeof value === 'number' && Number.isFinite(value)) {
      into.add(PriceGuard.canonical(String(Math.abs(value))));
    } else if (typeof value === 'string') {
      for (const match of value.matchAll(/\d+(?:\.\d+)?/g))
        into.add(PriceGuard.canonical(match[0]));
    } else if (Array.isArray(value)) {
      for (const item of value) PriceGuard.collect(item, into);
    } else if (value !== null && typeof value === 'object') {
      for (const item of Object.values(value)) PriceGuard.collect(item, into);
    }
  }
}
