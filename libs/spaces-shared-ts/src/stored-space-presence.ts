import type { SpacePresenceRole } from '@libs/permissions-shared-ts/permission-catalog';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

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

type SpacePresenceRow = SpaceHostRow & {
  readonly joined_id: string | null;
};

export async function storedSpacePresence(
  db: Pick<SqlClient, 'query'>,
  spaceId: string,
  actor: SpaceActor
): Promise<SpacePresenceRole | null> {
  const rows = await db.query(sql<SpacePresenceRow>`
    SELECT s.host_id, s.host_member_id, s.host_account_id, su.id AS joined_id
    FROM spaces AS s
    LEFT JOIN spaces_users AS su
      ON su.id = ${spaceUserEntityId(spaceId, actor.memberId)}
      AND su.deleted_at IS NULL
      AND su.joined = ${true}
    WHERE s.id = ${spaceId}
      AND s.deleted_at IS NULL
      AND (s.stopped_at IS NULL AND s.ended_at IS NULL)
    LIMIT 1
  `);
  const row = rows[0];
  if (row === undefined || (row.host_id ?? '').length === 0) return null;
  if (hostsSpace(row, actor)) return 'host';
  return row.joined_id !== null && row.joined_id !== undefined ? 'guest' : null;
}
