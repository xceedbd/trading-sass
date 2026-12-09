import { z } from 'zod';
import { countryCodeSchema, emailSchema, passwordSchema } from './common.js';

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().trim().min(1).max(120).optional(),
  country: countryCodeSchema,
  acceptTerms: z.literal(true, 'You must accept the Terms of Service'),
  acceptRiskDisclosure: z.literal(true, 'You must accept the Risk Disclosure'),
  acceptPrivacyPolicy: z.literal(true, 'You must accept the Privacy Policy'),
});
export type RegisterDto = z.output<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
  totpCode: z
    .string()
    .regex(/^\d{6}$/, 'Enter the 6-digit code')
    .optional(),
});
export type LoginDto = z.output<typeof loginSchema>;

export const verifyEmailSchema = z.object({ token: z.string().min(20).max(256) });
export type VerifyEmailDto = z.output<typeof verifyEmailSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordDto = z.output<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(256),
  password: passwordSchema,
});
export type ResetPasswordDto = z.output<typeof resetPasswordSchema>;

export const totpCodeSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});
export type TotpCodeDto = z.output<typeof totpCodeSchema>;

/** Turning 2FA off needs both the password and a current code. */
export const disableTwoFactorSchema = totpCodeSchema.extend({
  password: z.string().min(1).max(128),
});
export type DisableTwoFactorDto = z.output<typeof disableTwoFactorSchema>;

/** Returned by 2FA setup: show `otpauthUrl` as a QR code, `secret` for manual entry. */
export interface TwoFactorSetup {
  secret: string;
  otpauthUrl: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  role: 'CUSTOMER' | 'SUPPORT' | 'ADMIN';
  status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'BANNED';
  emailVerified: boolean;
  twoFactorEnabled: boolean;
}

/** Body of register / login / refresh responses (refresh token goes in an httpOnly cookie). */
export interface AuthSession extends AuthTokens {
  user: AuthUser;
}

export interface AuthTokens {
  accessToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
}
