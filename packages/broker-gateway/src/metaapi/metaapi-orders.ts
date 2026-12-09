import type { PlaceOrderRequest, PlaceOrderResult } from '../broker-gateway.js';
import { BrokerTradeRejectedError } from '../broker.errors.js';

/** MT retcodes that mean the order was accepted (placed, done, partially done). */
const ACCEPTED_RETCODES: ReadonlySet<number> = new Set([10008, 10009, 10010]);
const ACTION_TYPES = {
  BUY: { MARKET: 'ORDER_TYPE_BUY', LIMIT: 'ORDER_TYPE_BUY_LIMIT', STOP: 'ORDER_TYPE_BUY_STOP' },
  SELL: { MARKET: 'ORDER_TYPE_SELL', LIMIT: 'ORDER_TYPE_SELL_LIMIT', STOP: 'ORDER_TYPE_SELL_STOP' },
} as const;
/** MetaApi: comment + clientId together at most 26 characters (we send no comment). */
export const MAX_CLIENT_ID = 26;

interface TradeResponse {
  numericCode: number;
  stringCode: string;
  message: string;
  orderId?: string | undefined;
  positionId?: string | undefined;
}

/** Request body and result mapping for MetaApi's POST /trade. */
export class MetaApiOrders {
  /**
   * Prices and volume go as JSON numbers: transport only (MT works in
   * doubles); every calculation on our side stays in decimals.
   */
  static body(order: PlaceOrderRequest): Record<string, unknown> {
    if (order.clientId.length === 0 || order.clientId.length > MAX_CLIENT_ID) {
      throw new RangeError(`clientId must be 1-${String(MAX_CLIENT_ID)} characters`);
    }
    if (order.orderType !== 'MARKET' && order.openPrice === undefined) {
      throw new RangeError('openPrice is required for pending orders');
    }
    return {
      actionType: ACTION_TYPES[order.direction][order.orderType],
      symbol: order.symbol,
      volume: Number(order.volume),
      ...(order.orderType === 'MARKET' ? {} : { openPrice: Number(order.openPrice) }),
      stopLoss: Number(order.stopLoss),
      takeProfit: Number(order.takeProfit),
      clientId: order.clientId,
    };
  }

  static accepted(retcode: number): boolean {
    return ACCEPTED_RETCODES.has(retcode);
  }

  /** Throws `BrokerTradeRejectedError` unless the retcode means accepted. */
  static result(res: TradeResponse): PlaceOrderResult {
    if (!MetaApiOrders.accepted(res.numericCode)) {
      throw new BrokerTradeRejectedError(res.numericCode, res.stringCode, res.message);
    }
    return {
      retcode: res.numericCode,
      orderId: res.orderId ?? null,
      positionId: res.positionId ?? null,
    };
  }
}
