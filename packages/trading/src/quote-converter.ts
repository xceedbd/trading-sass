import { Prisma } from '@app/database';

export interface QuotePrice {
  bid: string;
  ask: string;
}

/** Looks up a broker symbol's price; null when the broker doesn't offer it. */
export type PriceLookup = (brokerSymbol: string) => Promise<QuotePrice | null>;

export interface ConversionInput {
  /** Currency the symbol's profit is paid in (JPY for USDJPY); null to guess from a 6-letter name. */
  profitCurrency: string | null;
  accountCurrency: string;
  /** Our canonical name (USDJPY) and the broker's (USDJPYm) to copy any prefix/suffix. */
  symbolName: string;
  brokerSymbol: string;
}

const CURRENCY = /^[A-Z]{3}$/;

/**
 * Rate from a symbol's profit currency to the account currency, for
 * `PositionSizer.quoteToAccountRate`: 1 when they match, else the broker's
 * own `<profit><account>` pair (mid price) or `1 / <account><profit>`.
 * Broker affixes are kept (EURUSDm on Exness → USDJPYm). Null when no pair
 * is offered: the customer then enters the lot themselves.
 */
export class QuoteConverter {
  constructor(private readonly price: PriceLookup) {}

  async rate(input: ConversionInput): Promise<string | null> {
    const profit = (
      input.profitCurrency ?? QuoteConverter.quoteOf(input.symbolName)
    )?.toUpperCase();
    const account = input.accountCurrency.toUpperCase();
    if (profit === undefined || !CURRENCY.test(profit) || !CURRENCY.test(account)) return null;
    if (profit === account) return '1';

    const { prefix, suffix } = QuoteConverter.affixes(input.symbolName, input.brokerSymbol);
    const direct = await this.mid(`${prefix}${profit}${account}${suffix}`);
    if (direct !== null) return direct.toString();
    const inverse = await this.mid(`${prefix}${account}${profit}${suffix}`);
    if (inverse !== null)
      return new Prisma.Decimal(1).div(inverse).toSignificantDigits(10).toString();
    return null;
  }

  private async mid(brokerSymbol: string): Promise<Prisma.Decimal | null> {
    const price = await this.price(brokerSymbol).catch(() => null);
    if (price === null) return null;
    const mid = new Prisma.Decimal(price.bid).plus(price.ask).div(2);
    return mid.greaterThan(0) ? mid : null;
  }

  /** Last three letters of a plain 6-letter FX name. */
  static quoteOf(symbolName: string): string | undefined {
    return /^[A-Z]{6}$/.test(symbolName) ? symbolName.slice(3) : undefined;
  }

  static affixes(symbolName: string, brokerSymbol: string): { prefix: string; suffix: string } {
    const at = brokerSymbol.indexOf(symbolName);
    if (at < 0) return { prefix: '', suffix: '' };
    return {
      prefix: brokerSymbol.slice(0, at),
      suffix: brokerSymbol.slice(at + symbolName.length),
    };
  }
}
