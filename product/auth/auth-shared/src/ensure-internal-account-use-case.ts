import type { Clock } from '@platform/clock-shared/types';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import { retryConflictingTransaction } from '@platform/sql-client-shared/conflict-retry';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { CreateId } from '@platform/uuid-shared/create-id';

import { AccountProvisioningService } from './account-provisioning';

export class EnsureInternalAccountUseCase {
  constructor(
    private readonly db: SqlClient,
    private readonly time: {
      readonly clock: Clock;
      readonly createId: CreateId;
    },
    private readonly authServer: AuthServerPort
  ) {}

  async execute(args: {
    readonly synthetic?: boolean;
    externalUserId: string;
    upgradeUserId?: string | null;
    now?: () => number;
    createId?: CreateId;
  }): Promise<string> {
    const upgradeUserId = args.upgradeUserId;
    if (
      upgradeUserId !== undefined &&
      upgradeUserId !== null &&
      upgradeUserId.length > 0
    ) {
      const upgraded = await retryConflictingTransaction(
        this.db,
        (tx) =>
          new AccountProvisioningService(
            tx,
            this.time,
            this.authServer
          ).claimGuestUpgrade({ ...args, upgradeUserId }),
        'read-committed'
      );
      if (upgraded !== null) return upgraded;
    }
    return retryConflictingTransaction(this.db, async (tx) => {
      return new AccountProvisioningService(
        tx,
        this.time,
        this.authServer
      ).ensureInternalAccountIdForExternalUser(args);
    });
  }
}
