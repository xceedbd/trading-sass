import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { AppError } from '../errors/index.js';

const VERSION = 'v1';
const IV_BYTES = 12;

/**
 * Encrypts small secrets at rest (TOTP seeds, bot tokens) with AES-256-GCM
 * (CLAUDE.md §4.9). Output: `v1:<iv>:<tag>:<ciphertext>`, base64url parts.
 * The key is 32 bytes given as 64 hex chars (`ENCRYPTION_KEY`).
 */
export class SecretBox {
  private readonly key: Buffer;

  constructor(hexKey: string) {
    if (!/^[0-9a-fA-F]{64}$/.test(hexKey)) {
      throw new AppError('ENCRYPTION_KEY must be 64 hex characters (32 bytes)', 500, {
        code: 'CONFIG_ERROR',
        expose: false,
      });
    }
    this.key = Buffer.from(hexKey, 'hex');
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [VERSION, iv, cipher.getAuthTag(), data]
      .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
      .join(':');
  }

  decrypt(payload: string): string {
    const [version, iv, tag, data] = payload.split(':');
    if (version !== VERSION || iv === undefined || tag === undefined || data === undefined) {
      throw new AppError('Unreadable encrypted value', 500, {
        code: 'DECRYPT_FAILED',
        expose: false,
      });
    }
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64url'));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([
        decipher.update(Buffer.from(data, 'base64url')),
        decipher.final(),
      ]).toString('utf8');
    } catch (cause) {
      throw new AppError('Unreadable encrypted value', 500, {
        code: 'DECRYPT_FAILED',
        cause,
        expose: false,
      });
    }
  }
}
