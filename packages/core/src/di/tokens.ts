/** Injection tokens for interfaces (tsyringe cannot inject interfaces by type). */
export const TOKENS = {
  Config: Symbol.for('app.Config'),
  Logger: Symbol.for('app.Logger'),
  Clock: Symbol.for('app.Clock'),
  EventBus: Symbol.for('app.EventBus'),
  TransactionRunner: Symbol.for('app.TransactionRunner'),
  BrokerGateway: Symbol.for('app.BrokerGateway'),
  PaymentGateway: Symbol.for('app.PaymentGateway'),
  LlmClient: Symbol.for('app.LlmClient'),
  NotificationChannels: Symbol.for('app.NotificationChannels'),
  Mailer: Symbol.for('app.Mailer'),
  JobQueue: Symbol.for('app.JobQueue'),
  QueueMonitor: Symbol.for('app.QueueMonitor'),
} as const;

export type Token = (typeof TOKENS)[keyof typeof TOKENS];
