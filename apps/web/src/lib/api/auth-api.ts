import type {
  AuthSession,
  AuthUser,
  DisableTwoFactorDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  TwoFactorSetup,
} from '@app/shared';
import { ApiClient } from './api-client';

/** `/auth/*`. These calls never trigger a token refresh themselves. */
export class AuthApi extends ApiClient {
  register(dto: RegisterDto): Promise<AuthSession> {
    return this.post('/auth/register', dto, { skipRefresh: true });
  }

  login(dto: LoginDto): Promise<AuthSession> {
    return this.post('/auth/login', dto, { skipRefresh: true });
  }

  /** Uses the httpOnly refresh cookie; no body. */
  refresh(): Promise<AuthSession> {
    return this.post('/auth/refresh', undefined, { skipRefresh: true });
  }

  logout(): Promise<void> {
    return this.post('/auth/logout', undefined, { skipRefresh: true });
  }

  me(): Promise<AuthUser> {
    return this.get('/auth/me');
  }

  verifyEmail(token: string): Promise<AuthUser> {
    return this.post('/auth/verify-email', { token }, { skipRefresh: true });
  }

  resendVerification(): Promise<{ sent: boolean }> {
    return this.post('/auth/resend-verification');
  }

  forgotPassword(dto: ForgotPasswordDto): Promise<{ sent: boolean }> {
    return this.post('/auth/forgot-password', dto, { skipRefresh: true });
  }

  resetPassword(dto: ResetPasswordDto): Promise<{ reset: boolean }> {
    return this.post('/auth/reset-password', dto, { skipRefresh: true });
  }

  /** Starts 2FA setup: a new secret to scan; nothing changes until `enableTwoFactor`. */
  setupTwoFactor(): Promise<TwoFactorSetup> {
    return this.post('/auth/2fa/setup');
  }

  enableTwoFactor(code: string): Promise<AuthUser> {
    return this.post('/auth/2fa/enable', { code });
  }

  disableTwoFactor(dto: DisableTwoFactorDto): Promise<AuthUser> {
    return this.post('/auth/2fa/disable', dto);
  }
}
