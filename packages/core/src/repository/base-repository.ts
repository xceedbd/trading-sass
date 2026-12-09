import { NotFoundError } from '../errors/index.js';
import type { Paginated } from '../http/api-response.js';

/**
 * The subset of a Prisma model delegate (`prisma.user`, `prisma.signal`...)
 * that the base repository uses. Prisma delegates satisfy it structurally.
 */
export interface CrudDelegate<TModel, TWhere, TCreate, TUpdate, TOrderBy> {
  findUnique(args: { where: { id: string } }): PromiseLike<TModel | null>;
  findFirst(args: { where?: TWhere }): PromiseLike<TModel | null>;
  findMany(args: {
    where?: TWhere;
    skip?: number;
    take?: number;
    orderBy?: TOrderBy;
  }): PromiseLike<TModel[]>;
  count(args: { where?: TWhere }): PromiseLike<number>;
  create(args: { data: TCreate }): PromiseLike<TModel>;
  update(args: { where: { id: string }; data: TUpdate }): PromiseLike<TModel>;
  delete(args: { where: { id: string } }): PromiseLike<TModel>;
}

export interface PageRequest {
  page?: number;
  pageSize?: number;
}

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/**
 * Generic data access for one model. Subclasses pass their Prisma delegate
 * and add model-specific queries. Only repositories talk to Prisma (§4.4).
 */
export abstract class BaseRepository<
  TModel,
  TWhere = Record<string, unknown>,
  TCreate = Record<string, unknown>,
  TUpdate = Record<string, unknown>,
  TOrderBy = Record<string, 'asc' | 'desc'>,
> {
  /** Human-readable name used in `NotFoundError` messages. */
  protected abstract readonly entityName: string;

  protected constructor(
    protected readonly delegate: CrudDelegate<TModel, TWhere, TCreate, TUpdate, TOrderBy>,
  ) {}

  async findById(id: string): Promise<TModel | null> {
    return this.delegate.findUnique({ where: { id } });
  }

  async findByIdOrThrow(id: string): Promise<TModel> {
    const found = await this.findById(id);
    if (found === null) throw new NotFoundError(this.entityName, id);
    return found;
  }

  async findOne(where: TWhere): Promise<TModel | null> {
    return this.delegate.findFirst({ where });
  }

  async findMany(where?: TWhere, orderBy?: TOrderBy): Promise<TModel[]> {
    return this.delegate.findMany({
      ...(where === undefined ? {} : { where }),
      ...(orderBy === undefined ? {} : { orderBy }),
    });
  }

  async paginate(
    request: PageRequest = {},
    where?: TWhere,
    orderBy?: TOrderBy,
  ): Promise<Paginated<TModel>> {
    const page = Math.max(1, Math.floor(request.page ?? 1));
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Math.floor(request.pageSize ?? DEFAULT_PAGE_SIZE)),
    );
    const filter = where === undefined ? {} : { where };
    const [items, total] = await Promise.all([
      this.delegate.findMany({
        ...filter,
        ...(orderBy === undefined ? {} : { orderBy }),
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.delegate.count(filter),
    ]);
    return {
      items,
      meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    };
  }

  async count(where?: TWhere): Promise<number> {
    return this.delegate.count(where === undefined ? {} : { where });
  }

  async create(data: TCreate): Promise<TModel> {
    return this.delegate.create({ data });
  }

  async update(id: string, data: TUpdate): Promise<TModel> {
    return this.delegate.update({ where: { id }, data });
  }

  /** Permanent delete. Prefer `softDelete` for user-facing data. */
  async hardDelete(id: string): Promise<TModel> {
    return this.delegate.delete({ where: { id } });
  }

  /** Sets `deletedAt`; only for models that have that column. */
  async softDelete(id: string, at: Date): Promise<TModel> {
    return this.delegate.update({ where: { id }, data: { deletedAt: at } as TUpdate });
  }
}
