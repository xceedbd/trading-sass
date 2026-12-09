import type {
  AuthSession,
  AuthUser,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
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
}
