import { publicConfig } from '../config';
import { HealthApi } from './health-api';

export * from './api-client';
export * from './health-api';

/** App-wide client instances (auth token wiring arrives in F-010). */
export const api = {
  health: new HealthApi({ baseUrl: publicConfig.apiUrl }),
} as const;
