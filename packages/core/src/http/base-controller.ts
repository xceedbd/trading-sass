import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ApiSuccess, Paginated } from './api-response.js';

export type AsyncRoute = (req: Request, res: Response) => Promise<void>;

/**
 * Base for all HTTP controllers. Controllers only parse input, call a
 * service and respond (CLAUDE.md §4.4).
 */
export abstract class BaseController {
  /** Wraps an async method so thrown errors reach the error middleware. */
  protected handle(route: AsyncRoute): RequestHandler {
    return (req: Request, res: Response, next: NextFunction) => {
      route.call(this, req, res).catch(next);
    };
  }

  protected ok(res: Response, data: unknown): void {
    const body: ApiSuccess<unknown> = { success: true, data };
    res.status(200).json(body);
  }

  protected created(res: Response, data: unknown): void {
    const body: ApiSuccess<unknown> = { success: true, data };
    res.status(201).json(body);
  }

  protected accepted(res: Response, data: unknown): void {
    const body: ApiSuccess<unknown> = { success: true, data };
    res.status(202).json(body);
  }

  protected noContent(res: Response): void {
    res.status(204).end();
  }

  protected paginated<T>(res: Response, page: Paginated<T>): void {
    const body: ApiSuccess<T[]> = { success: true, data: page.items, meta: page.meta };
    res.status(200).json(body);
  }
}
