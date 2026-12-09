import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { Config, baseEnvSchema } from '../config/index.js';
import { ConfigError } from '../errors/index.js';

const schema = baseEnvSchema.extend({
  API_PORT: z.coerce.number().int().positive(),
  JWT_ACCESS_SECRET: z.string().min(16),
});

describe('Config', () => {
  it('parses, coerces and applies defaults', () => {
    const config = Config.load(schema, { API_PORT: '4000', JWT_ACCESS_SECRET: 'x'.repeat(16) });
    expect(config.get('API_PORT')).toBe(4000);
    expect(config.get('NODE_ENV')).toBe('development');
    expect(config.get('LOG_LEVEL')).toBe('info');
    expect(config.isProduction).toBe(false);
  });

  it('treats empty values (KEY= in .env) as unset', () => {
    const optional = schema.extend({ OPTIONAL_KEY: z.string().min(1).optional() });
    const config = Config.load(optional, {
      API_PORT: '4000',
      JWT_ACCESS_SECRET: 'x'.repeat(16),
      OPTIONAL_KEY: '',
      LOG_LEVEL: '',
    });
    expect(config.get('OPTIONAL_KEY')).toBeUndefined();
    expect(config.get('LOG_LEVEL')).toBe('info');
    expect(() => Config.load(schema, { API_PORT: '4000', JWT_ACCESS_SECRET: '' })).toThrow(
      ConfigError,
    );
  });

  it('is read-only', () => {
    const config = Config.load(schema, { API_PORT: '1', JWT_ACCESS_SECRET: 'x'.repeat(16) });
    expect(Object.isFrozen(config.all)).toBe(true);
  });

  it('fails fast with variable names but never values', () => {
    const secret = 'short-secret';
    let thrown: unknown;
    try {
      Config.load(schema, { API_PORT: 'abc', JWT_ACCESS_SECRET: secret, NODE_ENV: 'production' });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ConfigError);
    const error = thrown as ConfigError;
    expect(error.message).toContain('API_PORT');
    expect(error.message).toContain('JWT_ACCESS_SECRET');
    expect(JSON.stringify({ m: error.message, d: error.details })).not.toContain(secret);
  });
});
