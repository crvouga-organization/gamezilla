import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  getRequestReadScope,
  type RequestReadScope,
} from '@platform/sql-client-shared/statement-cache';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import type { SpacePresenceRole } from '@product/permissions-shared/permission-catalog';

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
  readonly departures: number | null;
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

export function spaceMembershipsSql(
  memberId: string,
  spaces: Sql<unknown>
): Sql<SpacePresenceRow> {
  return sql<SpacePresenceRow>`SELECT s.host_id,s.host_member_id,s.host_account_id,s.visibility,su.id AS listed_id,CASE WHEN su.joined=${true} THEN su.id END AS joined_id,su.participation_revision AS departures FROM spaces AS s LEFT JOIN spaces_users AS su ON su.space_id=s.id AND su.user_id=${memberId} AND su.deleted_at IS NULL WHERE ${spaces} AND s.deleted_at IS NULL AND s.stopped_at IS NULL AND s.ended_at IS NULL`;
}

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
    `sm:${spaceId}:${actor.memberId}`,
    async () => {
      const rows = await db.query(
        spaceMembershipsSql(actor.memberId, sql`s.id=${spaceId}`)
      );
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
