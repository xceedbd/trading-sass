import { inject, injectable, TOKENS } from '@app/core';
import type { CookieOptions, Request, Response } from 'express';
import type { ApiConfig } from '../../config/api-env.js';

export const REFRESH_COOKIE = 'refresh_token';
/** The browser sends the cookie only to auth routes. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

/** Reads and writes the httpOnly refresh-token cookie. */
@injectable()
export class AuthCookie {
  private readonly options: CookieOptions;

  constructor(@inject(TOKENS.Config) config: ApiConfig) {
    this.options = {
      httpOnly: true,
      secure: config.get('COOKIE_SECURE') ?? config.isProduction,
      sameSite: 'strict',
      path: REFRESH_COOKIE_PATH,
    };
  }

  set(res: Response, token: string, expiresAt: Date): void {
    res.cookie(REFRESH_COOKIE, token, { ...this.options, expires: expiresAt });
  }

  clear(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, this.options);
  }

  read(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const value = cookies?.[REFRESH_COOKIE];
    return typeof value === 'string' && value !== '' ? value : undefined;
  }
}
