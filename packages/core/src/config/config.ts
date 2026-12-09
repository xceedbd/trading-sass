import { z } from 'zod';
import { ConfigError, type ValidationIssue } from '../errors/index.js';

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

/** Variables every process needs. Apps extend this with `.extend({...})`. */
export const baseEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
});

export type BaseEnv = z.output<typeof baseEnvSchema>;

/**
 * Typed, validated, read-only configuration. Load once at boot; an invalid
 * environment throws `ConfigError` (fail fast). Error messages list variable
 * names only, never their values, so secrets cannot leak into logs.
 */
export class Config<TValues extends Record<string, unknown>> {
  private readonly values: Readonly<TValues>;

  private constructor(values: TValues) {
    this.values = Object.freeze({ ...values });
  }

  static load<S extends z.ZodType<Record<string, unknown>>>(
    schema: S,
    env: Record<string, string | undefined> = process.env,
  ): Config<z.output<S>> {
    // `KEY=` in a .env file means "not set", so optional values fall back to their defaults.
    const present = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ''));
    const result = schema.safeParse(present);
    if (!result.success) {
      const issues: ValidationIssue[] = result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      const names = issues.map((i) => i.path).join(', ');
      throw new ConfigError(`Invalid environment configuration: ${names}`, issues);
    }
    return new Config(result.data);
  }

  get<K extends keyof TValues>(key: K): TValues[K] {
    return this.values[key];
  }

  get all(): Readonly<TValues> {
    return this.values;
  }

  get isProduction(): boolean {
    return this.values['NODE_ENV'] === 'production';
  }

  get isTest(): boolean {
    return this.values['NODE_ENV'] === 'test';
  }
}
