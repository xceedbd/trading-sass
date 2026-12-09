import { ExternalServiceError, type Logger } from '@app/core';
import type { z } from 'zod';
import type {
  BrokerDeal,
  BrokerDealEntry,
  BrokerDealReason,
  BrokerPendingOrder,
  BrokerPosition,
  TradeActionResult,
} from '../broker-gateway.js';
import { BrokerTradeRejectedError } from '../broker.errors.js';
import { MetaApiOrders } from './metaapi-orders.js';
import { accountPath, type MetaApiRegions } from './metaapi-regions.js';
import {
  dealsSchema,
  ordersSchema,
  positionsSchema,
  tradeResponseSchema,
  type dealSchema,
} from './metaapi.schemas.js';

const ENTRIES: Record<string, BrokerDealEntry> = {
  DEAL_ENTRY_IN: 'IN',
  DEAL_ENTRY_OUT: 'OUT',
  DEAL_ENTRY_INOUT: 'INOUT',
  DEAL_ENTRY_OUT_BY: 'OUT_BY',
};
const REASONS: Record<string, BrokerDealReason> = {
  DEAL_REASON_SL: 'SL',
  DEAL_REASON_TP: 'TP',
  DEAL_REASON_SO: 'STOP_OUT',
};

/**
 * Terminal state (positions, pending orders, deals) and position actions
 * (modify SL/TP, partial close, cancel) over MetaApi's REST API. Actions
 * go through POST /trade and are never retried by the HTTP layer.
 */
export class MetaApiTerminal {
  constructor(
    private readonly logger: Logger,
    private readonly regions: MetaApiRegions,
  ) {}

  async positions(providerAccountId: string): Promise<BrokerPosition[]> {
    const { client } = await this.regions.for(providerAccountId);
    const rows = await client.call('GET', `${accountPath(providerAccountId)}/positions`, {
      schema: positionsSchema,
    });
    return rows.map((p) => ({
      id: p.id,
      symbol: p.symbol,
      direction: p.type === 'POSITION_TYPE_SELL' ? 'SELL' : 'BUY',
      volume: p.volume,
      openPrice: p.openPrice,
      currentPrice: p.currentPrice,
      stopLoss: p.stopLoss === undefined || p.stopLoss === '0' ? null : p.stopLoss,
      takeProfit: p.takeProfit === undefined || p.takeProfit === '0' ? null : p.takeProfit,
      clientId: p.clientId ?? null,
      openedAt: new Date(p.time),
    }));
  }

  async orders(providerAccountId: string): Promise<BrokerPendingOrder[]> {
    const { client } = await this.regions.for(providerAccountId);
    const rows = await client.call('GET', `${accountPath(providerAccountId)}/orders`, {
      schema: ordersSchema,
    });
    return rows.map((o) => ({ id: o.id, symbol: o.symbol, clientId: o.clientId ?? null }));
  }

  async dealsByPosition(providerAccountId: string, positionId: string): Promise<BrokerDeal[]> {
    const { client } = await this.regions.for(providerAccountId);
    try {
      const rows = await client.call(
        'GET',
        `${accountPath(providerAccountId)}/history-deals/position/${encodeURIComponent(positionId)}`,
        { schema: dealsSchema },
      );
      return rows
        .filter((d) => d.price !== undefined && d.volume !== undefined)
        .map((d) => MetaApiTerminal.deal(d))
        .sort((a, b) => a.time.getTime() - b.time.getTime());
    } catch (error) {
      if (error instanceof ExternalServiceError && error.upstreamStatus === 404) return [];
      throw error;
    }
  }

  modifyPosition(
    providerAccountId: string,
    change: { positionId: string; stopLoss: string; takeProfit: string | null },
  ): Promise<TradeActionResult> {
    return this.action(providerAccountId, {
      actionType: 'POSITION_MODIFY',
      positionId: change.positionId,
      stopLoss: Number(change.stopLoss),
      ...(change.takeProfit === null ? {} : { takeProfit: Number(change.takeProfit) }),
    });
  }

  closePartially(
    providerAccountId: string,
    close: { positionId: string; volume: string },
  ): Promise<TradeActionResult> {
    return this.action(providerAccountId, {
      actionType: 'POSITION_PARTIAL',
      positionId: close.positionId,
      volume: Number(close.volume),
    });
  }

  cancelOrder(providerAccountId: string, orderId: string): Promise<TradeActionResult> {
    return this.action(providerAccountId, { actionType: 'ORDER_CANCEL', orderId });
  }

  private async action(
    providerAccountId: string,
    body: Record<string, unknown>,
  ): Promise<TradeActionResult> {
    const { client } = await this.regions.for(providerAccountId);
    const res = await client.call('POST', `${accountPath(providerAccountId)}/trade`, {
      retry: false,
      schema: tradeResponseSchema,
      body,
    });
    if (!MetaApiOrders.accepted(res.numericCode)) {
      this.logger.warn(
        { providerAccountId, action: body['actionType'], retcode: res.numericCode },
        'MetaApi trade action rejected',
      );
      throw new BrokerTradeRejectedError(res.numericCode, res.stringCode, res.message);
    }
    return { retcode: res.numericCode };
  }

  private static deal(d: z.output<typeof dealSchema>): BrokerDeal {
    return {
      id: d.id,
      entry: ENTRIES[d.entryType ?? ''] ?? 'OTHER',
      price: d.price ?? '0',
      volume: d.volume ?? '0',
      profit: d.profit,
      commission: d.commission,
      swap: d.swap,
      time: new Date(d.time),
      reason: d.reason === undefined ? null : (REASONS[d.reason] ?? 'OTHER'),
    };
  }
}
