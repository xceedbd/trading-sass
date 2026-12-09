import { describe, expect, it } from 'vitest';
import { SecretBox } from '../index.js';

const KEY = 'a'.repeat(64);

describe('SecretBox', () => {
  it('round-trips and uses a fresh IV each time', () => {
    const box = new SecretBox(KEY);
    const a = box.encrypt('JBSWY3DPEHPK3PXP');
    const b = box.encrypt('JBSWY3DPEHPK3PXP');
    expect(a).not.toBe(b);
    expect(a.startsWith('v1:')).toBe(true);
    expect(a).not.toContain('JBSWY3DPEHPK3PXP');
    expect(box.decrypt(a)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('detects tampering and wrong keys', () => {
    const box = new SecretBox(KEY);
    const sealed = box.encrypt('secret');
    const parts = sealed.split(':');
    const flipped = [...parts.slice(0, 3), `${parts[3] === 'A' ? 'B' : 'A'}${parts[3] ?? ''}`].join(
      ':',
    );
    expect(() => box.decrypt(flipped)).toThrow(/Unreadable/);
    expect(() => new SecretBox('b'.repeat(64)).decrypt(sealed)).toThrow(/Unreadable/);
    expect(() => box.decrypt('garbage')).toThrow(/Unreadable/);
  });

  it('requires a 32-byte hex key', () => {
    expect(() => new SecretBox('short')).toThrow(/64 hex/);
  });
});
