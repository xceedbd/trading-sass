import type { ITransactionRunner } from '@app/core';
import type { Prisma, PrismaClient } from './generated/prisma/client.js';

export type TransactionClient = Prisma.TransactionClient;

/** `ITransactionRunner` for `BaseService.withTransaction`, backed by Prisma interactive transactions. */
export class PrismaTransactionRunner implements ITransactionRunner<TransactionClient> {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly options: { timeoutMs?: number; maxWaitMs?: number } = {},
  ) {}

  run<T>(fn: (tx: TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn, {
      timeout: this.options.timeoutMs ?? 10_000,
      maxWait: this.options.maxWaitMs ?? 5_000,
    });
  }
}
