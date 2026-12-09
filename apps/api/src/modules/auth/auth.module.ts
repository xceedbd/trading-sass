import { BaseModule, TOKENS, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import type { Redis } from 'ioredis';
import { API_TOKENS } from '../../bootstrap/tokens.js';
import type { ApiConfig } from '../../config/api-env.js';
import { RateLimiterFactory } from '../../http/rate-limiter.js';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthController } from './auth.controller.js';
import { AuthCookie } from './auth.cookie.js';
import { registerAuthDocs } from './auth.docs.js';
import { AuthGuard } from './auth.guard.js';
import { buildAuthRoutes } from './auth.routes.js';
import { AuthTokenRepository } from './repositories/auth-token.repository.js';
import { SessionRepository } from './repositories/session.repository.js';
import { UserRepository } from './repositories/user.repository.js';
import { AccessTokenService } from './services/access-token.service.js';
import { AccountService } from './services/account.service.js';
import { AuthService } from './services/auth.service.js';
import { PasswordHasher } from './services/password-hasher.js';
import { SecureTokens } from './services/secure-tokens.js';
import { SessionService } from './services/session.service.js';
import { TwoFactorService } from './services/two-factor.service.js';
import { TwoFactorController } from './two-factor.controller.js';

/**
 * Accounts and sessions: register, login, rotating refresh tokens, logout,
 * email verification, password reset, TOTP two-factor. Exports `AuthGuard` for other modules.
 */
export class AuthModule extends BaseModule {
  readonly name = 'auth';
  readonly basePath = '/auth';

  override register(container: DependencyContainer): void {
    for (const cls of [
      UserRepository,
      SessionRepository,
      AuthTokenRepository,
      PasswordHasher,
      SecureTokens,
      AccessTokenService,
      SessionService,
      TwoFactorService,
      AccountService,
      AuthService,
      AuthCookie,
      AuthGuard,
      AuthController,
      TwoFactorController,
    ]) {
      container.registerSingleton(cls as new (...args: never[]) => unknown);
    }
    registerAuthDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    const config = container.resolve<ApiConfig>(TOKENS.Config);
    const limiter = RateLimiterFactory.create({
      windowMs: config.get('AUTH_RATE_LIMIT_WINDOW_MS'),
      limit: config.get('AUTH_RATE_LIMIT_MAX'),
      redis: container.isRegistered(API_TOKENS.Redis)
        ? container.resolve<Redis>(API_TOKENS.Redis)
        : undefined,
      prefix: 'rl:auth:',
    });
    return buildAuthRoutes(
      container.resolve(AuthController),
      container.resolve(TwoFactorController),
      container.resolve(AuthGuard),
      limiter,
    );
  }
}
