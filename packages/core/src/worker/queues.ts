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
  BACKTEST: 'backtest',
  EXPLANATION: 'explanation',
  MONITORING: 'monitoring',
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export const ALL_QUEUE_NAMES: readonly QueueName[] = Object.values(QUEUE_NAMES);

/** Backtest queue job (F-027b): API producer and worker consumer share these. */
export const BACKTEST_RUN_JOB = 'run';
export const backtestJobId = (runId: string): string => `backtest:${runId}`;

/** Explanation queue job (F-029): the analysis worker enqueues one per new signal. */
export const EXPLAIN_SIGNAL_JOB = 'explain';
export const explainJobId = (signalId: string): string => `explain:${signalId}`;

/** Notifications queue job (F-031): one per stored notification row. */
export const SEND_NOTIFICATION_JOB = 'send';
export const notificationJobId = (notificationId: string): string => `notify:${notificationId}`;

/** Signal dispatch queue job (F-032): one per new signal, fans it out to entitled users. */
export const DISPATCH_SIGNAL_JOB = 'dispatch';
export const dispatchJobId = (signalId: string): string => `dispatch:${signalId}`;

/** Execution queue job (F-037): one per (auto-trading account, signal); never runs twice. */
export const EXECUTE_SIGNAL_JOB = 'execute';
export const executionJobId = (brokerAccountId: string, signalId: string): string =>
  `execute:${brokerAccountId}:${signalId}`;
