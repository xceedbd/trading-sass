import { Router } from 'express';
import type { DependencyContainer } from 'tsyringe';
import { AppError } from '../errors/index.js';

/**
 * A feature module (auth, signals, trading...). Registers its classes in the
 * DI container and exposes its routes (CLAUDE.md §4.1).
 */
export abstract class BaseModule {
  /** Unique module name, e.g. `auth`. */
  abstract readonly name: string;
  /** Mount path under `/api/v1`, e.g. `/auth`. `null` for modules without HTTP routes. */
  abstract readonly basePath: string | null;

  /** Register services, repositories and adapters. Default: nothing. */
  register(_container: DependencyContainer): void {
    // optional
  }

  /** Build the module's router. Default: no routes. */
  routes(_container: DependencyContainer): Router | null {
    return null;
  }
}

/** Loads a list of modules: registers them all, then mounts their routers. */
export class ModuleRegistry {
  private readonly modules: readonly BaseModule[];

  constructor(modules: readonly BaseModule[]) {
    const names = new Set<string>();
    for (const module of modules) {
      if (names.has(module.name)) {
        throw new AppError(`Duplicate module name: ${module.name}`, 500, {
          code: 'DUPLICATE_MODULE',
        });
      }
      names.add(module.name);
    }
    this.modules = modules;
  }

  get names(): string[] {
    return this.modules.map((m) => m.name);
  }

  registerAll(container: DependencyContainer): void {
    for (const module of this.modules) module.register(container);
  }

  /** Returns one router with every module mounted at its `basePath`. */
  buildRouter(container: DependencyContainer): Router {
    const root = Router();
    for (const module of this.modules) {
      const router = module.routes(container);
      if (router !== null && module.basePath !== null) root.use(module.basePath, router);
    }
    return root;
  }
}
