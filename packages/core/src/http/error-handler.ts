import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError, ValidationError } from '../errors/index.js';
import type { Logger } from '../logger/index.js';
import type { ApiErrorBody } from './api-response.js';

/** Maps any thrown error to the standard JSON error envelope. */
export class ErrorHandler {
  constructor(private readonly logger: Logger) {}

  static toAppError(error: unknown): AppError {
    if (error instanceof AppError) return error;
    if (error instanceof ZodError) {
      return new ValidationError(
        'Validation failed',
        error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      );
    }
    if (isBodyParserError(error)) {
      return new AppError('Malformed request body', 400, { code: 'BAD_REQUEST' });
    }
    return new AppError('Internal server error', 500, { cause: error });
  }

  readonly middleware: ErrorRequestHandler = (
    error: unknown,
    req: Request,
    res: Response,
    _next: NextFunction,
  ) => {
    const appError = ErrorHandler.toAppError(error);
    const requestId = res.locals['requestId'] as string | undefined;

    if (appError.statusCode >= 500) {
      this.logger.error(
        { err: appError.cause ?? appError, requestId, method: req.method, path: req.path },
        appError.message,
      );
    } else {
      this.logger.warn(
        { code: appError.code, requestId, method: req.method, path: req.path },
        appError.message,
      );
    }

    const body: ApiErrorBody = {
      success: false,
      error: {
        code: appError.code,
        message: appError.expose ? appError.message : 'Internal server error',
        ...(appError.expose && appError.details !== undefined ? { details: appError.details } : {}),
        ...(requestId === undefined ? {} : { requestId }),
      },
    };
    res.status(appError.statusCode).json(body);
  };
}

function isBodyParserError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    error.type === 'entity.parse.failed'
  );
}
