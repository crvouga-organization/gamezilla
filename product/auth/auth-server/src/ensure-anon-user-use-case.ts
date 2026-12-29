import type { Clock } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  numberedTransaction,
  type RaisedNumbers,
} from '@platform/sync-engine-server/numbered-transaction';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { EnsureAnonUserResult } from '@product/auth-shared/anon-user-service';
import { AnonUserService } from '@product/auth-shared/anon-user-service';
import { identityChanges } from './identity-changes';

export class EnsureAnonUserUseCase {
  constructor(
    private readonly db: SqlClient,
    private readonly time: {
      readonly clock: Clock;
      readonly createId: CreateId;
    }
  ) {}

  async execute(args: {
    readonly deviceId: string;
    readonly forceNew?: boolean;
    readonly userId?: string;
    readonly now?: () => number;
    readonly createId?: CreateId;
  }): Promise<EnsureAnonUserResult & { readonly numbers: RaisedNumbers }> {
    const { result, numbers } = await numberedTransaction(
      this.db,
      (tx) => new AnonUserService(tx, this.time).ensureForDevice(args),
      {
        now: args.now ?? this.time.clock.now,
        changed: (ensured) =>
          identityChanges(
            ensured.changed ? [ensured.userId, ...ensured.leftAccountIds] : []
          ),
        mode: 'serializable-pipelined-begin',
      }
    );
    return { ...result, numbers };
  }
}
