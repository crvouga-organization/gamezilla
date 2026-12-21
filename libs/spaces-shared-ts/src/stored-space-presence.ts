import type { SpacePresenceRole } from '@libs/permissions-shared-ts/permission-catalog';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import {
  getRequestReadScope,
  type RequestReadScope,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { rememberRead } from '@pkgs/sync-engine-shared-ts/define-mutation';

import { spaceUserEntityId } from './participation-ids';
import { isSpaceHostActor } from './space-participation-policy';

type SpaceHostRow = {
  readonly host_id: string | null;
  readonly host_member_id: string | null;
  readonly host_account_id: string | null;
};

export type SpaceActor = {
  readonly memberId: string;
  readonly accountId: string | null;
  readonly deviceId: string;
};

function hostsSpace(row: SpaceHostRow, actor: SpaceActor): boolean {
  const hostId = row.host_id ?? '';
  return isSpaceHostActor({
    hostId,
    hostMemberId: row.host_member_id ?? row.host_account_id ?? hostId,
    hostAccountId: row.host_account_id,
    memberId: actor.memberId,
    accountId: actor.accountId,
    deviceId: actor.deviceId,
  });
}

export type SpacePresenceRow = SpaceHostRow & {
  readonly visibility: string | null;
  readonly listed_id: string | null;
  readonly joined_id: string | null;
};

function isSpacePresenceRow(
  value: unknown
): value is SpacePresenceRow | undefined {
  return (
    value === undefined ||
    (typeof value === 'object' && value !== null && 'host_id' in value)
  );
}

export const spaceMembershipReaders = new WeakMap<
  RequestReadScope,
  (
    spaceId: string,
    actor: SpaceActor
  ) => Promise<SpacePresenceRow | undefined | null> | undefined
>();

export async function readSpaceMembership(
  db: Pick<SqlClient, 'query'>,
  spaceId: string,
  actor: SpaceActor
): Promise<SpacePresenceRow | undefined> {
  const scope = getRequestReadScope(db);
  const hit = scope && spaceMembershipReaders.get(scope)?.(spaceId, actor);
  if (hit !== undefined) {
    const resolved = await hit;
    if (resolved !== null) return resolved;
  }
  return rememberRead(
    db,
    `space-membership:${spaceId}:${actor.memberId}`,
    async () => {
      const rows = await db.query(sql<SpacePresenceRow>`
        SELECT s.host_id, s.host_member_id, s.host_account_id, s.visibility,
          su.id AS listed_id, CASE WHEN su.joined = ${true} THEN su.id END AS joined_id
        FROM spaces AS s
        LEFT JOIN spaces_users AS su
          ON su.id = ${spaceUserEntityId(spaceId, actor.memberId)}
          AND su.deleted_at IS NULL
        WHERE s.id = ${spaceId}
          AND s.deleted_at IS NULL
          AND (s.stopped_at IS NULL AND s.ended_at IS NULL)
        LIMIT 1
      `);
      return rows[0];
    },
    isSpacePresenceRow
  );
}

export function membershipRole(
  row: SpacePresenceRow | undefined,
  actor: SpaceActor
): SpacePresenceRole | null {
  if (row === undefined || (row.host_id ?? '').length === 0) return null;
  if (hostsSpace(row, actor)) return 'host';
  return row.joined_id !== null && row.joined_id !== undefined ? 'guest' : null;
}

export async function storedSpacePresence(
  db: Pick<SqlClient, 'query'>,
  spaceId: string,
  actor: SpaceActor
): Promise<SpacePresenceRole | null> {
  return membershipRole(await readSpaceMembership(db, spaceId, actor), actor);
}
