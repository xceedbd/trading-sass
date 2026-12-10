import type { BaseModule } from '@app/core';
import { AdminModule } from './admin/index.js';
import { AuditModule } from './audit/index.js';
import { AuthModule } from './auth/index.js';
import { BacktestsModule } from './backtests/index.js';
import { BillingModule } from './billing/index.js';
import { BrokerAccountsModule } from './broker-accounts/index.js';
import { ConsentsModule } from './consents/index.js';
import { EngineConfigsModule } from './engine-configs/index.js';
import { HealthModule } from './health/index.js';
import { MonitoringModule } from './monitoring/index.js';
import { NotificationsModule } from './notifications/index.js';
import { PlansModule } from './plans/index.js';
import { RiskModule } from './risk/index.js';
import { SettingsModule } from './settings/index.js';
import { SignalsModule } from './signals/index.js';
import { SymbolsModule } from './symbols/index.js';
import { TradesModule } from './trades/index.js';
import { UserSymbolsModule } from './user-symbols/index.js';

/** Every feature module, in load order. New modules are added here. */
export const createModules = (): BaseModule[] => [
  new HealthModule(),
  new SettingsModule(),
  new AuditModule(),
  new AuthModule(),
  new ConsentsModule(),
  new PlansModule(),
  new BillingModule(),
  new SymbolsModule(),
  new UserSymbolsModule(),
  new BrokerAccountsModule(),
  new RiskModule(),
  new SignalsModule(),
  new TradesModule(),
  new NotificationsModule(),
  new BacktestsModule(),
  new EngineConfigsModule(),
  new AdminModule(),
  new MonitoringModule(),
];
