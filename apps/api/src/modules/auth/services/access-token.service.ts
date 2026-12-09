import { inject, injectable, TOKENS, type IClock } from '@app/core';
import { errors, jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import type { ApiConfig } from '../../../config/api-env.js';
import { InvalidTokenError } from '../auth.errors.js';

export const ROLES = ['CUSTOMER', 'SUPPORT', 'ADMIN'] as const;
export type UserRole = (typeof ROLES)[number];

/** Who is calling, taken from a verified access token. */
export interface AuthContext {
  userId: string;
  role: UserRole;
  sessionId: string;
}

const ISSUER = 'trading-sass';
const AUDIENCE = 'trading-sass-api';

const claimsSchema = z.object({
  sub: z.string().min(1),
  role: z.enum(ROLES),
  sid: z.string().min(1),
});

/** Signs and verifies short-lived access tokens (JWT, HS256). Stateless. */
@injectable()
export class AccessTokenService {
  private readonly key: Uint8Array;
  readonly ttlSeconds: number;

  constructor(
    @inject(TOKENS.Config) config: ApiConfig,
    @inject(TOKENS.Clock) private readonly clock: IClock,
  ) {
    this.key = new TextEncoder().encode(config.get('JWT_ACCESS_SECRET'));
    this.ttlSeconds = Math.floor(config.get('JWT_ACCESS_TTL') / 1000);
  }

  async sign(context: AuthContext): Promise<string> {
    const now = Math.floor(this.clock.now().getTime() / 1000);
    return new SignJWT({ role: context.role, sid: context.sessionId })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(context.userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(now)
      .setExpirationTime(now + this.ttlSeconds)
      .sign(this.key);
  }

  async verify(token: string): Promise<AuthContext> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
        currentDate: this.clock.now(),
      });
      const claims = claimsSchema.parse(payload);
      return { userId: claims.sub, role: claims.role, sessionId: claims.sid };
    } catch (error) {
      const expired = error instanceof errors.JWTExpired;
      throw new InvalidTokenError(expired ? 'Access token expired' : 'Invalid access token', 401);
    }
  }
}
