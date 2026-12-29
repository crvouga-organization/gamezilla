import type { AccessScope } from '@product/permissions-shared/access-scope';
import { decideGrantsForActor } from '@product/permissions-shared/decide-for-actor';
import {
  type AppGrantKey,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import type {
  AccessIdentity,
  AccessReader,
} from '@product/permissions-shared/read-access';

export function decideGrantsOnServer(
  db: AccessReader,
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

export async function canAdminister(
  db: AccessReader,
  identity: AccessIdentity,
  nowMs: number
): Promise<boolean> {
  if (identity.isAnon || !identity.accountId) return false;
  const grants = await decideGrantsForActor(db, {
    identity,
    keys: [PERMISSION.adminAccess],
    nowMs,
    clientAtMs: nowMs,
  });
  return grants.includes(PERMISSION.adminAccess);
}
