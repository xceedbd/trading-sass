import type { MySymbolsDto, TradingStyle, UserSymbolsUpdateDto } from '@app/shared';

/** Chosen pairs → chosen styles, in the order they were picked. */
export type Selection = ReadonlyMap<string, readonly TradingStyle[]>;

export const fromMine = (mine: MySymbolsDto): Selection =>
  new Map(mine.symbols.map((s) => [s.symbolId, s.styles]));

/**
 * Adds or removes a pair. A new pair starts with every style the plan
 * allows; nothing is added once the plan limit is reached.
 */
export const togglePair = (
  selection: Selection,
  symbolId: string,
  maxSymbols: number,
  planStyles: readonly TradingStyle[],
): Selection => {
  const next = new Map(selection);
  if (next.has(symbolId)) next.delete(symbolId);
  else if (next.size < maxSymbols) next.set(symbolId, [...planStyles]);
  return next;
};

/** Turns one style on or off for a chosen pair; the last style can't be turned off. */
export const toggleStyle = (
  selection: Selection,
  symbolId: string,
  style: TradingStyle,
): Selection => {
  const styles = selection.get(symbolId);
  if (styles === undefined) return selection;
  const nextStyles = styles.includes(style)
    ? styles.filter((s) => s !== style)
    : [...styles, style];
  if (nextStyles.length === 0) return selection;
  return new Map(selection).set(symbolId, nextStyles);
};

export const toUpdate = (selection: Selection): UserSymbolsUpdateDto => ({
  symbols: [...selection].map(([symbolId, styles]) => ({ symbolId, styles: [...styles] })),
});
