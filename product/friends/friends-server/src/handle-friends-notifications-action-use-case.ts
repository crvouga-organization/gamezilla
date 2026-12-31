import type { Clock } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  numberedTransaction,
  type RaisedNumbers,
} from '@platform/sync-engine-server/numbered-transaction';
import { changesToOwners } from '@platform/sync-engine-shared/owner-changes';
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
  ): Promise<
    FriendsNotificationsActionResult & { readonly numbers: RaisedNumbers }
  > {
    const { result, numbers } = await numberedTransaction(
      this.db,
      (tx) => new FriendsNotificationsActionHandler(tx, this.time).handle(args),
      {
        now: () => this.time.clock.now(),
        changed: ({ userIds, tables }) =>
          tables.length === 0 ? new Map() : changesToOwners(userIds, tables),
      }
    );
    return { ...result, numbers };
  }
}
