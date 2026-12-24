import type { Notification } from '@product/notifications-shared/notification';
import type {
  DeactivateNotificationInput,
  PublishNotificationInput,
} from '@product/notifications-shared/publish-types';
import type { Clock } from '@platform/clock-shared/types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { deactivateNotification, publishNotification } from './publish';

export type NotificationsCtx = {
  readonly tx: SqlTx;
  readonly clock: Clock;
  readonly createId: CreateId;
};

export class Notifications {
  constructor(private readonly ctx: NotificationsCtx) {}

  async send(input: PublishNotificationInput): Promise<Notification> {
    return publishNotification(
      this.ctx.tx,
      input,
      this.ctx.clock.now,
      this.ctx.createId
    );
  }

  async deactivate(input: DeactivateNotificationInput): Promise<boolean> {
    return deactivateNotification(this.ctx.tx, input, this.ctx.clock.now);
  }
}
