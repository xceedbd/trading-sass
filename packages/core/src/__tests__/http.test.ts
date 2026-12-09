import express, { Router, type Request, type Response } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  BaseController,
  BaseModule,
  ErrorHandler,
  LoggerFactory,
  ModuleRegistry,
  NotFoundError,
  ValidationPipe,
  createChildContainer,
  type DependencyContainer,
} from '../index.js';

const pageQuerySchema = z.object({ page: z.coerce.number().int().min(1) });
const createItemSchema = z.object({ name: z.string().min(2), qty: z.number().int().positive() });

class ItemsController extends BaseController {
  readonly create = this.handle(async (req: Request, res: Response) => {
    const dto = ValidationPipe.parse(createItemSchema, req.body);
    this.created(res, { id: 'i1', ...dto });
    await Promise.resolve();
  });

  readonly get = this.handle(async (req: Request, _res: Response) => {
    await Promise.resolve();
    throw new NotFoundError('Item', String(req.params['id']));
  });

  readonly list = this.handle(async (_req: Request, res: Response) => {
    await Promise.resolve();
    this.paginated(res, {
      items: [{ id: 'i1' }],
      meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });
  });

  readonly crash = this.handle(async () => {
    await Promise.resolve();
    throw new Error('database password=hunter2 leaked?');
  });

  readonly query = this.handle(async (_req: Request, res: Response) => {
    await Promise.resolve();
    this.ok(res, ValidationPipe.get(res, 'query', pageQuerySchema));
  });
}

class ItemsModule extends BaseModule {
  readonly name = 'items';
  readonly basePath = '/items';

  override register(container: DependencyContainer): void {
    container.registerSingleton(ItemsController);
  }

  override routes(container: DependencyContainer): Router {
    const c = container.resolve(ItemsController);
    const router = Router();
    router.post('/', c.create);
    router.get('/', c.list);
    router.get('/crash', c.crash);
    router.get('/query', ValidationPipe.middleware({ query: pageQuerySchema }), c.query);
    router.get('/:id', c.get);
    return router;
  }
}

class NoRoutesModule extends BaseModule {
  readonly name = 'background';
  readonly basePath = null;
}

function buildApp() {
  const container = createChildContainer();
  const registry = new ModuleRegistry([new ItemsModule(), new NoRoutesModule()]);
  registry.registerAll(container);
  const app = express();
  app.use(express.json());
  app.use((_req, res, next) => {
    res.locals['requestId'] = 'req-1';
    next();
  });
  app.use('/api/v1', registry.buildRouter(container));
  app.use(new ErrorHandler(LoggerFactory.silent()).middleware);
  return app;
}

describe('BaseController + ModuleRegistry + ErrorHandler', () => {
  const app = buildApp();

  it('returns the success envelope', async () => {
    const res = await request(app).post('/api/v1/items').send({ name: 'Gold', qty: 2 });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true, data: { id: 'i1', name: 'Gold', qty: 2 } });
  });

  it('returns paginated meta', async () => {
    const res = await request(app).get('/api/v1/items');
    expect(res.body.meta).toEqual({ page: 1, pageSize: 20, total: 1, totalPages: 1 });
  });

  it('maps validation errors to 400 with issues', async () => {
    const res = await request(app).post('/api/v1/items').send({ name: 'G', qty: -1 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.issues.map((i: { path: string }) => i.path)).toEqual([
      'name',
      'qty',
    ]);
    expect(res.body.error.requestId).toBe('req-1');
  });

  it('maps AppError subclasses', async () => {
    const res = await request(app).get('/api/v1/items/abc');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Item abc not found', requestId: 'req-1' },
    });
  });

  it('hides unknown error details', async () => {
    const res = await request(app).get('/api/v1/items/crash');
    expect(res.status).toBe(500);
    expect(res.body.error.message).toBe('Internal server error');
    expect(JSON.stringify(res.body)).not.toContain('hunter2');
  });

  it('handles malformed JSON as 400', async () => {
    const res = await request(app)
      .post('/api/v1/items')
      .set('content-type', 'application/json')
      .send('{bad json');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('validation middleware stores parsed query', async () => {
    const ok = await request(app).get('/api/v1/items/query?page=3');
    expect(ok.body.data).toEqual({ page: 3 });
    const bad = await request(app).get('/api/v1/items/query?page=0');
    expect(bad.status).toBe(400);
  });

  it('rejects duplicate module names', () => {
    expect(() => new ModuleRegistry([new ItemsModule(), new ItemsModule()])).toThrow(/Duplicate/);
  });
});
