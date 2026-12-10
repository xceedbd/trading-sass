import { AsyncLocalStorage } from 'node:async_hooks';
import type { RequestHandler } from 'express';
import { ClientMetaReader, type ClientMeta } from './client-meta.js';

const storage = new AsyncLocalStorage<ClientMeta>();

/**
 * Where the current request came from, available to services without passing
 * it through every call (used by the audit log for the caller's IP).
 */
export class RequestContext {
  static middleware(): RequestHandler {
    return (req, _res, next) => {
      storage.run(ClientMetaReader.from(req), next);
    };
  }

  /** The current request's client, or null outside a request (jobs, tests). */
  static current(): ClientMeta | null {
    return storage.getStore() ?? null;
  }
}
