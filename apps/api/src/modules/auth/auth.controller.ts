import { BaseController, injectable, ValidationPipe } from '@app/core';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '@app/shared';
import type { Request, Response } from 'express';
import { AuthCookie } from './auth.cookie.js';
import { InvalidTokenError } from './auth.errors.js';
import { AuthGuard } from './auth.guard.js';
import { AccountService } from './services/account.service.js';
import { AuthService, type AuthResult } from './services/auth.service.js';
import type { ClientMeta } from './services/session.service.js';

@injectable()
export class AuthController extends BaseController {
  constructor(
    private readonly auth: AuthService,
    private readonly account: AccountService,
    private readonly cookie: AuthCookie,
  ) {
    super();
  }

  readonly register = this.handle(async (req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', registerSchema);
    const result = await this.auth.register(dto, AuthController.meta(req));
    this.setSession(res, result);
    this.created(res, result.body);
  });

  readonly login = this.handle(async (req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', loginSchema);
    const result = await this.auth.login(dto, AuthController.meta(req));
    this.setSession(res, result);
    this.ok(res, result.body);
  });

  readonly refresh = this.handle(async (req: Request, res: Response) => {
    const token = this.cookie.read(req);
    if (token === undefined) throw new InvalidTokenError('No session, please sign in', 401);
    try {
      const result = await this.auth.refresh(token);
      this.setSession(res, result);
      this.ok(res, result.body);
    } catch (error) {
      if (error instanceof InvalidTokenError) this.cookie.clear(res);
      throw error;
    }
  });

  readonly logout = this.handle(async (req: Request, res: Response) => {
    await this.auth.logout(this.cookie.read(req));
    this.cookie.clear(res);
    this.noContent(res);
  });

  readonly me = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.auth.me(AuthGuard.context(res).userId));
  });

  readonly verifyEmail = this.handle(async (_req: Request, res: Response) => {
    const { token } = ValidationPipe.get(res, 'body', verifyEmailSchema);
    this.ok(res, await this.account.verifyEmail(token));
  });

  readonly resendVerification = this.handle(async (_req: Request, res: Response) => {
    await this.account.resendVerification(AuthGuard.context(res).userId);
    this.accepted(res, { sent: true });
  });

  readonly forgotPassword = this.handle(async (_req: Request, res: Response) => {
    const { email } = ValidationPipe.get(res, 'body', forgotPasswordSchema);
    await this.account.forgotPassword(email);
    this.accepted(res, { sent: true });
  });

  readonly resetPassword = this.handle(async (_req: Request, res: Response) => {
    const { token, password } = ValidationPipe.get(res, 'body', resetPasswordSchema);
    await this.account.resetPassword(token, password);
    this.cookie.clear(res);
    this.ok(res, { reset: true });
  });

  private setSession(res: Response, result: AuthResult): void {
    this.cookie.set(res, result.refreshToken, result.refreshExpiresAt);
  }

  private static meta(req: Request): ClientMeta {
    return {
      ip: req.ip?.slice(0, 45) ?? null,
      userAgent: req.get('user-agent')?.slice(0, 255) ?? null,
    };
  }
}
