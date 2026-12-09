import { injectable } from '@app/core';
import { argon2id, hash, verify } from 'argon2';

/** argon2id password hashing (CLAUDE.md §4.9). Never log the inputs. */
@injectable()
export class PasswordHasher {
  /** Hash of a random string, used to spend the same time when a user doesn't exist. */
  private dummyHash: Promise<string> | undefined;

  hash(password: string): Promise<string> {
    return hash(password, { type: argon2id });
  }

  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false; // malformed hash
    }
  }

  /** Runs a verify against a fixed hash so "no such user" takes as long as a wrong password. */
  async verifyDummy(password: string): Promise<false> {
    this.dummyHash ??= this.hash('dummy-password-for-timing-0');
    await this.verify(await this.dummyHash, password);
    return false;
  }
}
