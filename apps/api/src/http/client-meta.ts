import type { Request } from 'express';

/** Where a request came from; stored with sessions and consents. */
export interface ClientMeta {
  ip: string | null;
  userAgent: string | null;
}

export class ClientMetaReader {
  static from(req: Request): ClientMeta {
    return {
      ip: req.ip?.slice(0, 45) ?? null,
      userAgent: req.get('user-agent')?.slice(0, 255) ?? null,
    };
  }
}
