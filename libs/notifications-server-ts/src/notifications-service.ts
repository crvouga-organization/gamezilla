import type { Notification } from '@libs/notifications-shared-ts/notification';
import type {
  DeactivateNotificationInput,
  PublishNotificationInput,
} from '@libs/notifications-shared-ts/publish-types';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { deactivateNotification, publishNotification } from './publish';

export type NotificationsCtx = {
  readonly tx: SqlTx;
  readonly clock: Clock;
  readonly createId: CreateId;
};

export class Notifications {
  constructor(private readonly ctx: NotificationsCtx) {}

  send(input: PublishNotificationInput): Promise<Notification> {
    return new Promise<Notification>((resolve) => {
      resolve(
        publishNotification(
          this.ctx.tx,
          input,
          this.ctx.clock.now,
          this.ctx.createId
        )
      );
    });
  }

  deactivate(input: DeactivateNotificationInput): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      resolve(deactivateNotification(this.ctx.tx, input, this.ctx.clock.now));
    });
  }
}
