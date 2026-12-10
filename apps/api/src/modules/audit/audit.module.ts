import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { AuditController } from './audit.controller.js';
import { registerAuditDocs } from './audit.docs.js';
import { AuditRepository } from './audit.repository.js';
import { buildAuditRoutes } from './audit.routes.js';
import { AuditService } from './audit.service.js';

/** Audit trail: `AuditService.record` for every module, admin viewer (F-042). */
export class AuditModule extends BaseModule {
  readonly name = 'audit';
  readonly basePath = '/admin/audit-logs';

  override register(container: DependencyContainer): void {
    container.registerSingleton(AuditRepository);
    container.registerSingleton(AuditService);
    container.registerSingleton(AuditController);
    registerAuditDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildAuditRoutes(container.resolve(AuditController), container.resolve(AuthGuard));
  }
}
