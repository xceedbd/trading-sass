import { AppError } from '../errors/index.js';
import type { Logger } from '../logger/index.js';

/**
 * Runs a callback inside a database transaction. Implemented in
 * `@app/database` with Prisma's `$transaction`; `tx` is the transaction client.
 */
export interface ITransactionRunner<TTx = unknown> {
  run<T>(fn: (tx: TTx) => Promise<T>): Promise<T>;
}

/** Base for business-logic classes (CLAUDE.md §4.4). */
export abstract class BaseService<TTx = unknown> {
  protected readonly logger: Logger;
  private readonly transactions: ITransactionRunner<TTx> | undefined;

  protected constructor(logger: Logger, transactions?: ITransactionRunner<TTx>) {
    this.logger = logger.child({ service: new.target.name });
    this.transactions = transactions;
  }

  /** Run `fn` atomically. Requires a transaction runner in the constructor. */
  protected async withTransaction<T>(fn: (tx: TTx) => Promise<T>): Promise<T> {
    if (this.transactions === undefined) {
      throw new AppError(`${this.constructor.name} has no transaction runner`, 500, {
        code: 'NO_TRANSACTION_RUNNER',
      });
    }
    return this.transactions.run(fn);
  }
}
