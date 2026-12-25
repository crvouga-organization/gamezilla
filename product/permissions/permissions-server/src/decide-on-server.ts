import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { AccessScope } from '@product/permissions-shared/access-scope';
import { decideGrantsForActor } from '@product/permissions-shared/decide-for-actor';
import type { AppGrantKey } from '@product/permissions-shared/permission-catalog';

export function decideGrantsOnServer(
  db: Pick<SqlClient, 'query'>,
  args: {
    readonly actor: {
      readonly deviceId: string;
      readonly accountId: string | null;
    };
    readonly keys: readonly AppGrantKey[];
    readonly nowMs: number;
    readonly scope?: AccessScope;
  }
): Promise<readonly AppGrantKey[]> {
  return decideGrantsForActor(db, {
    identity: {
      actorId: args.actor.accountId ?? args.actor.deviceId,
      accountId: args.actor.accountId,
      isAnon: args.actor.accountId === null,
    },
    keys: args.keys,
    nowMs: args.nowMs,
    clientAtMs: args.nowMs,
    scope: args.scope,
  });
}
