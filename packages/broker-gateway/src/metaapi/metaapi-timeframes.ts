import type { Timeframe } from '@app/shared';

/** Our timeframe codes → MetaApi codes (MT5 supports all; MT4 lacks M2/M3/M10/H6/H12). */
export const METAAPI_TIMEFRAMES: Readonly<Record<Timeframe, string>> = {
  M1: '1m',
  M2: '2m',
  M3: '3m',
  M5: '5m',
  M10: '10m',
  M15: '15m',
  M30: '30m',
  H1: '1h',
  H4: '4h',
  H6: '6h',
  H12: '12h',
  D1: '1d',
  W1: '1w',
  MN1: '1mn',
};
