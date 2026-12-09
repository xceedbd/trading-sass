import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { ValidationError, type ValidationIssue } from '../errors/index.js';

export interface ValidationSchemas {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
}

export interface ValidatedRequestData {
  body?: unknown;
  query?: unknown;
  params?: unknown;
}

/** Validates untrusted input with zod and returns typed data (CLAUDE.md §4.6). */
export class ValidationPipe {
  static parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
    const result = schema.safeParse(data);
    if (!result.success) {
      const issues: ValidationIssue[] = result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      throw new ValidationError('Validation failed', issues);
    }
    return result.data;
  }

  /**
   * Express middleware. Parsed values are stored in `res.locals.validated`
   * (Express 5 makes `req.query` read-only), read them with `ValidationPipe.get`.
   */
  static middleware(schemas: ValidationSchemas): RequestHandler {
    return (req: Request, res: Response, next: NextFunction) => {
      try {
        const validated: ValidatedRequestData = {};
        if (schemas.body) validated.body = ValidationPipe.parse(schemas.body, req.body);
        if (schemas.query) validated.query = ValidationPipe.parse(schemas.query, req.query);
        if (schemas.params) validated.params = ValidationPipe.parse(schemas.params, req.params);
        res.locals['validated'] = validated;
        next();
      } catch (error) {
        next(error);
      }
    };
  }

  /** Returns the parsed part; pass the same schema to get its type back. */
  static get<S extends z.ZodType>(
    res: Response,
    part: keyof ValidatedRequestData,
    _schema: S,
  ): z.output<S> {
    const validated = res.locals['validated'] as ValidatedRequestData | undefined;
    return validated?.[part] as z.output<S>;
  }
}
