import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

const HEADER = 'x-request-id';
const VALID = /^[A-Za-z0-9._-]{8,64}$/;

/** Reuses a safe incoming `X-Request-Id` or creates one; echoes it back and stores it in `res.locals`. */
export class RequestIdMiddleware {
  static readonly header = HEADER;

  static handler(): RequestHandler {
    return (req: Request, res: Response, next: NextFunction) => {
      const incoming = req.header(HEADER);
      const id = incoming !== undefined && VALID.test(incoming) ? incoming : randomUUID();
      res.locals['requestId'] = id;
      res.setHeader(HEADER, id);
      next();
    };
  }
}
