import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerAuthDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });

  const user = z
    .object({
      id: z.string(),
      email: z.email(),
      name: z.string().nullable(),
      role: z.enum(['CUSTOMER', 'SUPPORT', 'ADMIN']),
      status: z.enum(['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'BANNED']),
      emailVerified: z.boolean(),
      twoFactorEnabled: z.boolean(),
    })
    .openapi('AuthUser');
  const session = z
    .object({
      success: z.literal(true),
      data: z.object({ user, accessToken: z.string(), expiresIn: z.number().int() }),
    })
    .openapi('AuthSession');
  const ok = (data: z.ZodType) => ({
    'application/json': { schema: z.object({ success: z.literal(true), data }) },
  });
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const error = (description: string) => ({ description, ...json(errorSchema) });
  const cookieNote = 'Sets the httpOnly `refresh_token` cookie (path /api/v1/auth).';

  const paths: Parameters<typeof registry.registerPath>[0][] = [
    {
      method: 'post',
      path: '/auth/register',
      summary: 'Create an account (sends a verification email)',
      request: { body: json(registerSchema) },
      responses: {
        201: { description: cookieNote, content: { 'application/json': { schema: session } } },
        400: error('Invalid input'),
        409: error('Email already registered (EMAIL_TAKEN)'),
        429: error('Too many attempts'),
      },
    },
    {
      method: 'post',
      path: '/auth/login',
      summary: 'Sign in with email and password',
      request: { body: json(loginSchema) },
      responses: {
        200: { description: cookieNote, content: { 'application/json': { schema: session } } },
        401: error('INVALID_CREDENTIALS or TWO_FACTOR_REQUIRED'),
        403: error('Account disabled (ACCOUNT_DISABLED)'),
        429: error('Too many attempts'),
      },
    },
    {
      method: 'post',
      path: '/auth/refresh',
      summary: 'New access token from the refresh cookie (rotates the cookie)',
      description:
        'Each refresh token works once. Reusing an old one revokes the session. ' +
        'Clients should refresh one request at a time.',
      responses: {
        200: { description: cookieNote, content: { 'application/json': { schema: session } } },
        401: error('No, expired or reused session (INVALID_TOKEN)'),
      },
    },
    {
      method: 'post',
      path: '/auth/logout',
      summary: 'Sign out this device (revokes the session, clears the cookie)',
      responses: { 204: { description: 'Signed out' } },
    },
    {
      method: 'get',
      path: '/auth/me',
      summary: 'The signed-in user',
      security: [{ bearerAuth: [] }],
      responses: { 200: { description: 'User', content: ok(user) }, 401: error('Not signed in') },
    },
    {
      method: 'post',
      path: '/auth/verify-email',
      summary: 'Confirm an email address with the token from the email link',
      request: { body: json(verifyEmailSchema) },
      responses: {
        200: { description: 'Verified user', content: ok(user) },
        400: error('Invalid or expired token (INVALID_TOKEN)'),
      },
    },
    {
      method: 'post',
      path: '/auth/resend-verification',
      summary: 'Send a new verification email',
      security: [{ bearerAuth: [] }],
      responses: {
        202: { description: 'Sent (if not yet verified)' },
        401: error('Not signed in'),
      },
    },
    {
      method: 'post',
      path: '/auth/forgot-password',
      summary: 'Email a password reset link (always 202, so accounts cannot be probed)',
      request: { body: json(forgotPasswordSchema) },
      responses: { 202: { description: 'Accepted' }, 429: error('Too many attempts') },
    },
    {
      method: 'post',
      path: '/auth/reset-password',
      summary: 'Set a new password with the reset token; signs out every device',
      request: { body: json(resetPasswordSchema) },
      responses: {
        200: { description: 'Password changed', content: ok(z.object({ reset: z.boolean() })) },
        400: error('Invalid or expired token (INVALID_TOKEN)'),
      },
    },
  ];
  for (const path of paths) registry.registerPath({ ...path, tags: ['auth'] });
};
