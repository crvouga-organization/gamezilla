import type { Clock } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { CreateId } from '@platform/uuid-shared/create-id';

import type {
  FriendsNotificationsActionArgs,
  FriendsNotificationsActionResult,
} from './friends-notifications-actions';
import { FriendsNotificationsActionHandler } from './friends-notifications-actions';

export class HandleFriendsNotificationsActionUseCase {
  constructor(
    private readonly db: SqlClient,
    private readonly time: {
      readonly clock: Clock;
      readonly createId: CreateId;
    }
  ) {}

  async execute(
    args: FriendsNotificationsActionArgs
  ): Promise<FriendsNotificationsActionResult> {
    return this.db.transaction(async (tx) => {
      const handler = new FriendsNotificationsActionHandler(tx, this.time);
      return handler.handle(args);
    });
  }
}
