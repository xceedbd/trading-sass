/** Every BullMQ queue in the system. Producers (api) and consumers (worker) use these names. */
export const QUEUE_NAMES = {
  SYSTEM: 'system',
  MARKET_DATA: 'market-data',
  ANALYSIS: 'analysis',
  SIGNAL_DISPATCH: 'signal-dispatch',
  EXECUTION: 'execution',
  TRADE_MANAGEMENT: 'trade-management',
  NOTIFICATIONS: 'notifications',
  BILLING: 'billing',
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export const ALL_QUEUE_NAMES: readonly QueueName[] = Object.values(QUEUE_NAMES);
