import type { User } from '@app/database';
import type { AuthUser } from '@app/shared';

/** Maps a database user to the public `AuthUser` shape (no hashes or secrets). */
export class AuthUserMapper {
  static toDto(user: User): AuthUser {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
      emailVerified: user.emailVerifiedAt !== null,
      twoFactorEnabled: user.twoFactorEnabled,
    };
  }
}
