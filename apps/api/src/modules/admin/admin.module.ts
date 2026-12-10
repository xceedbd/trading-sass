import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { AdminController } from './admin.controller.js';
import { registerAdminDocs } from './admin.docs.js';
import { AdminRepository } from './admin.repository.js';
import { buildAdminRoutes } from './admin.routes.js';
import { AdminService } from './admin.service.js';

/** Admin dashboard + user management (F-040; SPEC admin section). */
export class AdminModule extends BaseModule {
  readonly name = 'admin';
  readonly basePath = '/admin';

  override register(container: DependencyContainer): void {
    container.registerSingleton(AdminRepository);
    container.registerSingleton(AdminService);
    container.registerSingleton(AdminController);
    registerAdminDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildAdminRoutes(container.resolve(AdminController), container.resolve(AuthGuard));
  }
}
