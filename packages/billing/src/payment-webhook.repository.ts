import { Prisma, type PaymentProvider, type PrismaClient } from '@app/database';

/** Raw webhook log. The unique idempotency key makes each delivery count once. */
export class PaymentWebhookRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Stores the delivery and returns its id, or null if this key was already
   * processed successfully. A delivery that failed before can be retried.
   */
  async record(entry: {
    provider: PaymentProvider;
    idempotencyKey: string;
    invoiceId: string | null;
    payload: Record<string, unknown>;
  }): Promise<string | null> {
    try {
      const row = await this.prisma.paymentWebhook.create({
        data: { ...entry, signatureValid: true, payload: entry.payload as Prisma.InputJsonObject },
      });
      return row.id;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
      const existing = await this.prisma.paymentWebhook.findUniqueOrThrow({
        where: { idempotencyKey: entry.idempotencyKey },
      });
      return existing.processedAt !== null && existing.error === null ? null : existing.id;
    }
  }

  async finish(id: string, at: Date, error?: string): Promise<void> {
    await this.prisma.paymentWebhook.update({
      where: { id },
      data: { processedAt: at, error: error ?? null },
    });
  }
}
