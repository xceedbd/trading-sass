import { z } from 'zod';

/**
 * Prices arrive as JSON numbers. MT prices have at most ~6 decimals, which a
 * double round-trips exactly, so `String(n)` gives the decimal the broker sent.
 */
const decimal = z
  .union([z.number(), z.string()])
  .transform((v) => String(v))
  .pipe(z.string().regex(/^-?\d+(\.\d+)?(e-?\d+)?$/i, 'not a number'));

export const createAccountSchema = z.looseObject({
  id: z.string().min(1),
  state: z.string().optional(),
});

/** 202 body while broker settings detection runs. */
export const pendingSchema = z.looseObject({ message: z.string().optional() }).optional();

export const accountSchema = z.looseObject({
  _id: z.string().min(1),
  state: z.string(),
  connectionStatus: z.string().optional(),
  region: z.string().optional(),
});

export const accountInformationSchema = z.looseObject({
  broker: z.string(),
  currency: z.string(),
  server: z.string(),
  balance: decimal,
  equity: decimal,
  margin: decimal,
  freeMargin: decimal,
  leverage: z.number(),
  tradeAllowed: z.boolean(),
  type: z.string().optional(),
});

export const candleSchema = z.looseObject({
  symbol: z.string(),
  time: z.iso.datetime({ offset: true }),
  open: decimal,
  high: decimal,
  low: decimal,
  close: decimal,
  tickVolume: z.number(),
  spread: z.number().optional(),
});
export const candlesSchema = z.array(candleSchema);

export const priceSchema = z.looseObject({
  symbol: z.string(),
  bid: decimal,
  ask: decimal,
  time: z.iso.datetime({ offset: true }),
});

/** MetaApi error body: `details` is a code string or a list of validation issues. */
export const errorBodySchema = z.looseObject({
  error: z.string().optional(),
  message: z.string().optional(),
  details: z.unknown().optional(),
});
