import { NotFoundError } from '@app/core';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** Unknown routes return the standard 404 envelope. */
export const notFoundHandler: RequestHandler = (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  next(new NotFoundError(`Route ${req.method} ${req.path}`));
};
