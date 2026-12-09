import { ForbiddenError, injectable, UnauthorizedError } from '@app/core';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import {
  AccessTokenService,
  type AuthContext,
  type UserRole,
} from './services/access-token.service.js';

const BEARER = /^Bearer\s+(\S+)$/i;

/**
 * Route guards for every module: `authenticate` checks the access token,
 * `AuthGuard.requireRole` limits a route to some roles.
 */
@injectable()
export class AuthGuard {
  constructor(private readonly tokens: AccessTokenService) {}

  readonly authenticate: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
    const match = BEARER.exec(req.get('authorization') ?? '');
    const token = match?.[1];
    if (token === undefined) {
      next(new UnauthorizedError('Sign in required'));
      return;
    }
    this.tokens.verify(token).then((context) => {
      res.locals['auth'] = context;
      next();
    }, next);
  };

  /** Use after `authenticate`. */
  static requireRole(...roles: UserRole[]): RequestHandler {
    return (_req: Request, res: Response, next: NextFunction) => {
      const { role } = AuthGuard.context(res);
      next(roles.includes(role) ? undefined : new ForbiddenError());
    };
  }

  /** The caller of an authenticated route. */
  static context(res: Response): AuthContext {
    const auth = res.locals['auth'] as AuthContext | undefined;
    if (auth === undefined) throw new UnauthorizedError('Sign in required');
    return auth;
  }
}
