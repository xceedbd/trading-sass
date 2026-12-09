import { describe, expect, it } from 'vitest';
import { DatabaseClient } from '../database-client.js';

describe('DatabaseClient.toPoolConfig', () => {
  it('parses a mysql URL, decoding credentials, in UTC', () => {
    expect(
      DatabaseClient.toPoolConfig({ url: 'mysql://us%40er:p%3Ass@db.local:3307/trading_sass' }),
    ).toEqual({
      host: 'db.local',
      port: 3307,
      user: 'us@er',
      password: 'p:ss',
      database: 'trading_sass',
      connectionLimit: 10,
      timezone: 'Z',
      ssl: false,
      allowPublicKeyRetrieval: true,
    });
  });

  it('uses TLS instead of public key retrieval when the URL sets ssl=true', () => {
    const cfg = DatabaseClient.toPoolConfig({ url: 'mysql://u:p@h/db?ssl=true' });
    expect(cfg.ssl).toBe(true);
    expect(cfg.allowPublicKeyRetrieval).toBe(false);
    expect(cfg.database).toBe('db');
  });

  it('defaults the port and accepts a pool size', () => {
    const cfg = DatabaseClient.toPoolConfig({ url: 'mysql://u:p@h/db', connectionLimit: 3 });
    expect(cfg.port).toBe(3306);
    expect(cfg.connectionLimit).toBe(3);
  });

  it('rejects other protocols', () => {
    expect(() => DatabaseClient.toPoolConfig({ url: 'postgres://u:p@h/db' })).toThrow(/protocol/);
  });
});
