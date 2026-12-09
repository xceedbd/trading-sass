import { ValidationPipe } from '@app/core';
import {
  disableTwoFactorSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  totpCodeSchema,
  verifyEmailSchema,
} from '@app/shared';
import { Router, type RequestHandler } from 'express';
import type { z } from 'zod';
import type { AuthController } from './auth.controller.js';
import type { AuthGuard } from './auth.guard.js';
import type { TwoFactorController } from './two-factor.controller.js';

/** `limiter` is the stricter per-IP limit for credential and token endpoints. */
export const buildAuthRoutes = (
  controller: AuthController,
  twoFactor: TwoFactorController,
  guard: AuthGuard,
  limiter: RequestHandler,
): Router => {
  const body = (schema: z.ZodType): RequestHandler => ValidationPipe.middleware({ body: schema });
  const router = Router();
  router.post('/register', limiter, body(registerSchema), controller.register);
  router.post('/login', limiter, body(loginSchema), controller.login);
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.get('/me', guard.authenticate, controller.me);
  router.post('/verify-email', limiter, body(verifyEmailSchema), controller.verifyEmail);
  router.post('/resend-verification', guard.authenticate, limiter, controller.resendVerification);
  router.post('/forgot-password', limiter, body(forgotPasswordSchema), controller.forgotPassword);
  router.post('/reset-password', limiter, body(resetPasswordSchema), controller.resetPassword);
  const signedIn = [guard.authenticate, limiter];
  router.post('/2fa/setup', ...signedIn, twoFactor.setup);
  router.post('/2fa/enable', ...signedIn, body(totpCodeSchema), twoFactor.enable);
  router.post('/2fa/disable', ...signedIn, body(disableTwoFactorSchema), twoFactor.disable);
  return router;
};
