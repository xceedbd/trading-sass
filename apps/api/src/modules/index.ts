import type { BaseModule } from '@app/core';
import { AuthModule } from './auth/index.js';
import { HealthModule } from './health/index.js';

/** Every feature module, in load order. New modules are added here. */
export const createModules = (): BaseModule[] => [new HealthModule(), new AuthModule()];
