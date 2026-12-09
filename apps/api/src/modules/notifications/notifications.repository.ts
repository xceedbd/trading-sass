import { inject, injectable } from '@app/core';
import type { PrismaClient } from '@app/database';
import { NotificationRepository } from '@app/notifications';
import { API_TOKENS } from '../../bootstrap/tokens.js';

/** The shared @app/notifications repository, injectable in the API container. */
@injectable()
export class NotificationsRepository extends NotificationRepository {
  constructor(@inject(API_TOKENS.Prisma) prisma: PrismaClient) {
    super(prisma);
  }
}
