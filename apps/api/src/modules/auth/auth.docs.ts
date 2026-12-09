import {
  disableTwoFactorSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  totpCodeSchema,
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
        401: error('INVALID_CREDENTIALS, or TWO_FACTOR_REQUIRED (send totpCode)'),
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
    {
      method: 'post',
      path: '/auth/2fa/setup',
      summary: 'Start 2FA: new TOTP secret and otpauth:// link (show as QR code)',
      description: 'Two-factor stays off until /auth/2fa/enable confirms a code.',
      security: [{ bearerAuth: [] }],
      responses: {
        200: {
          description: 'Secret for the authenticator app',
          content: ok(z.object({ secret: z.string(), otpauthUrl: z.string() })),
        },
        409: error('2FA already on'),
      },
    },
    {
      method: 'post',
      path: '/auth/2fa/enable',
      summary: 'Turn 2FA on with the first code from the app',
      security: [{ bearerAuth: [] }],
      request: { body: json(totpCodeSchema) },
      responses: {
        200: { description: 'Updated user', content: ok(user) },
        401: error('Wrong code (TWO_FACTOR_REQUIRED)'),
        409: error('Already on, or setup not started'),
      },
    },
    {
      method: 'post',
      path: '/auth/2fa/disable',
      summary: 'Turn 2FA off (needs password and a current code)',
      security: [{ bearerAuth: [] }],
      request: { body: json(disableTwoFactorSchema) },
      responses: {
        200: { description: 'Updated user', content: ok(user) },
        401: error('Wrong password or code'),
        409: error('2FA is off'),
      },
    },
  ];
  for (const path of paths) registry.registerPath({ ...path, tags: ['auth'] });
};
