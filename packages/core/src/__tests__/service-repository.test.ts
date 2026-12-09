import { describe, expect, it } from 'vitest';
import {
  BaseRepository,
  BaseService,
  LoggerFactory,
  MAX_PAGE_SIZE,
  NotFoundError,
  type CrudDelegate,
  type ITransactionRunner,
  type Logger,
} from '../index.js';

interface Item {
  id: string;
  name: string;
  deletedAt: Date | null;
}
type Where = Partial<Pick<Item, 'name'>>;
type Create = Pick<Item, 'name'>;
type Update = Partial<Item>;

/** In-memory stand-in for a Prisma delegate. */
function fakeDelegate(seed: Item[]): CrudDelegate<
  Item,
  Where,
  Create,
  Update,
  Record<string, 'asc' | 'desc'>
> & {
  rows: Item[];
} {
  const rows = [...seed];
  const match = (w?: Where) => rows.filter((r) => w?.name === undefined || r.name === w.name);
  return {
    rows,
    findUnique: async ({ where }) => rows.find((r) => r.id === where.id) ?? null,
    findFirst: async ({ where }) => match(where)[0] ?? null,
    findMany: async ({ where, skip = 0, take }) =>
      match(where).slice(skip, take === undefined ? undefined : skip + take),
    count: async ({ where }) => match(where).length,
    create: async ({ data }) => {
      const row = { id: `i${String(rows.length + 1)}`, deletedAt: null, ...data };
      rows.push(row);
      return row;
    },
    update: async ({ where, data }) => {
      const row = rows.find((r) => r.id === where.id);
      if (!row) throw new Error('missing');
      Object.assign(row, data);
      return row;
    },
    delete: async ({ where }) => {
      const i = rows.findIndex((r) => r.id === where.id);
      return rows.splice(i, 1)[0]!;
    },
  };
}

class ItemRepository extends BaseRepository<Item, Where, Create, Update> {
  protected readonly entityName = 'Item';
  constructor(delegate: CrudDelegate<Item, Where, Create, Update, Record<string, 'asc' | 'desc'>>) {
    super(delegate);
  }
}

const seed: Item[] = Array.from({ length: 45 }, (_, i) => ({
  id: `i${String(i + 1)}`,
  name: i % 2 === 0 ? 'even' : 'odd',
  deletedAt: null,
}));

describe('BaseRepository', () => {
  it('finds by id or throws NotFoundError', async () => {
    const repo = new ItemRepository(fakeDelegate(seed));
    expect((await repo.findByIdOrThrow('i3')).name).toBe('even');
    await expect(repo.findByIdOrThrow('nope')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('paginates with clamped page size and filters', async () => {
    const repo = new ItemRepository(fakeDelegate(seed));
    const page = await repo.paginate({ page: 3, pageSize: 10 });
    expect(page.items.map((i) => i.id)).toEqual([
      'i21',
      'i22',
      'i23',
      'i24',
      'i25',
      'i26',
      'i27',
      'i28',
      'i29',
      'i30',
    ]);
    expect(page.meta).toEqual({ page: 3, pageSize: 10, total: 45, totalPages: 5 });

    const clamped = await repo.paginate({ page: -2, pageSize: 10_000 });
    expect(clamped.meta.page).toBe(1);
    expect(clamped.meta.pageSize).toBe(MAX_PAGE_SIZE);

    const filtered = await repo.paginate({}, { name: 'odd' });
    expect(filtered.meta.total).toBe(22);
  });

  it('creates, updates, soft and hard deletes', async () => {
    const delegate = fakeDelegate([]);
    const repo = new ItemRepository(delegate);
    const created = await repo.create({ name: 'gold' });
    await repo.update(created.id, { name: 'silver' });
    const at = new Date('2026-01-01T00:00:00Z');
    expect((await repo.softDelete(created.id, at)).deletedAt).toEqual(at);
    expect(await repo.count()).toBe(1);
    await repo.hardDelete(created.id);
    expect(await repo.count()).toBe(0);
  });
});

class TransferService extends BaseService<string> {
  constructor(logger: Logger, tx?: ITransactionRunner<string>) {
    super(logger, tx);
  }
  move(): Promise<string> {
    return this.withTransaction(async (tx) => `done in ${tx}`);
  }
}

describe('BaseService', () => {
  it('runs work inside the transaction runner', async () => {
    let calls = 0;
    const runner: ITransactionRunner<string> = {
      run: (fn) => {
        calls += 1;
        return fn('tx-1');
      },
    };
    await expect(new TransferService(LoggerFactory.silent(), runner).move()).resolves.toBe(
      'done in tx-1',
    );
    expect(calls).toBe(1);
  });

  it('fails clearly without a runner', async () => {
    await expect(new TransferService(LoggerFactory.silent()).move()).rejects.toThrow(
      /no transaction runner/,
    );
  });
});
