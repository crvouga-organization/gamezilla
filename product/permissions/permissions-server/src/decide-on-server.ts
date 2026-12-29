import type { SqlClient } from '@platform/sql-client-shared/interface';
import { getRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import type { AccessScope } from '@product/permissions-shared/access-scope';
import { decideGrantsForActor } from '@product/permissions-shared/decide-for-actor';
import type { AppGrantKey } from '@product/permissions-shared/permission-catalog';
import {
  type AccessIdentity,
  readAccess,
} from '@product/permissions-shared/read-access';

type ServerActor = {
  readonly deviceId: string;
  readonly accountId: string | null;
};

function accessIdentityOf(actor: ServerActor): AccessIdentity {
  return {
    actorId: actor.accountId ?? actor.deviceId,
    accountId: actor.accountId,
    isAnon: actor.accountId === null,
  };
}

export function readAccessAhead(
  db: Pick<SqlClient, 'query'>,
  args: { readonly actor: ServerActor; readonly nowMs: number }
): void {
  if (getRequestReadScope(db) === undefined) return;
  void readAccess(db, accessIdentityOf(args.actor), args.nowMs).catch(
    () => undefined
  );
}

export function decideGrantsOnServer(
  db: Pick<SqlClient, 'query'>,
  args: {
    readonly actor: ServerActor;
    readonly keys: readonly AppGrantKey[];
    readonly nowMs: number;
    readonly scope?: AccessScope;
  }
): Promise<readonly AppGrantKey[]> {
  return decideGrantsForActor(db, {
    identity: accessIdentityOf(args.actor),
    keys: args.keys,
    nowMs: args.nowMs,
    clientAtMs: args.nowMs,
    scope: args.scope,
  });
}
