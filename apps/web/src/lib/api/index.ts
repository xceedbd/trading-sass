import { SessionManager } from '../auth/session-manager';
import { LiveClient } from '../live/live-client';
import { publicConfig } from '../config';
import type { ApiClientOptions } from './api-client';
import { AdminApi } from './admin-api';
import { AuthApi } from './auth-api';
import { BillingApi } from './billing-api';
import { BrokerAccountsApi } from './broker-accounts-api';
import { ConsentsApi } from './consents-api';
import { EngineApi } from './engine-api';
import { HealthApi } from './health-api';
import { MySymbolsApi } from './my-symbols-api';
import { NotificationsApi } from './notifications-api';
import { PlansApi } from './plans-api';
import { RiskApi } from './risk-api';
import { SignalsApi } from './signals-api';
import { SymbolsApi } from './symbols-api';
import { TradesApi } from './trades-api';

export * from './admin-api';
export * from './api-client';
export * from './auth-api';
export * from './billing-api';
export * from './broker-accounts-api';
export * from './consents-api';
export * from './engine-api';
export * from './health-api';
export * from './my-symbols-api';
export * from './notifications-api';
export * from './plans-api';
export * from './risk-api';
export * from './signals-api';
export * from './symbols-api';
export * from './trades-api';

/** The browser session (access token in memory, refresh token in an httpOnly cookie). */
export const session = new SessionManager();

const options: ApiClientOptions = {
  baseUrl: publicConfig.apiUrl,
  getAccessToken: () => session.accessToken,
  refreshSession: () => session.refresh(),
};

/** App-wide client instances. */
export const api = {
  health: new HealthApi({ baseUrl: publicConfig.apiUrl }),
  auth: new AuthApi(options),
  plans: new PlansApi(options),
  billing: new BillingApi(options),
  consents: new ConsentsApi(options),
  symbols: new SymbolsApi(options),
  mySymbols: new MySymbolsApi(options),
  notifications: new NotificationsApi(options),
  signals: new SignalsApi(options),
  brokerAccounts: new BrokerAccountsApi(options),
  trades: new TradesApi(options),
  risk: new RiskApi(options),
  admin: new AdminApi(options),
  engine: new EngineApi(options),
} as const;

session.attach(api.auth);

/** Live events (one socket per tab, opened by the first subscriber). */
export const live = new LiveClient({
  apiUrl: publicConfig.apiUrl,
  getAccessToken: () => session.accessToken,
  refreshSession: () => session.refresh(),
});
