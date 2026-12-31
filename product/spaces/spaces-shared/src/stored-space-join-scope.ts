import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { AccessScope } from '@product/permissions-shared/access-scope';
import type { SpaceActor } from '@product/space-membership-shared/stored-space-presence';
import {
  membershipRole,
  readSpaceMembership,
} from '@product/space-membership-shared/stored-space-presence';

export async function areSpaceFriends(
  tx: Pick<SqlClient, 'query'>,
  args: {
    readonly viewerMemberId: string;
    readonly hostAccountId: string | null;
    readonly hostMemberId: string | null;
  }
): Promise<boolean> {
  const hostAccountId = args.hostAccountId ?? '';
  const hostMemberId = args.hostMemberId ?? '';
  if (args.viewerMemberId.length === 0) {
    return false;
  }
  const rows = await tx.query(sql<{ readonly id: string }>`
    SELECT id
    FROM friends_friendships
    WHERE deleted_at IS NULL
      AND (
        (
          user_low = ${args.viewerMemberId}
          AND (
            user_high = ${hostAccountId}
            OR user_high = ${hostMemberId}
          )
        )
        OR (
          user_high = ${args.viewerMemberId}
          AND (
            user_low = ${hostAccountId}
            OR user_low = ${hostMemberId}
          )
        )
      )
    ORDER BY id ASC
    LIMIT 1
  `);
  return rows.length > 0;
}

async function isFriendOfHost(
  db: Pick<SqlClient, 'query'>,
  spaceId: string,
  memberId: string
): Promise<boolean> {
  if (memberId.length === 0) return false;
  const rows = await db.query(sql<{ readonly id: string }>`
    SELECT f.id
    FROM friends_friendships AS f
    INNER JOIN spaces AS s ON s.id = ${spaceId}
    WHERE f.deleted_at IS NULL
      AND (
        (f.user_low = ${memberId} AND f.user_high IN (s.host_account_id, s.host_member_id))
        OR (f.user_high = ${memberId} AND f.user_low IN (s.host_account_id, s.host_member_id))
      )
    ORDER BY f.id ASC
    LIMIT 1
  `);
  return rows.length > 0;
}

export async function storedSpaceJoinScope(
  db: Pick<SqlClient, 'query'>,
  spaceId: string,
  actor: SpaceActor
): Promise<AccessScope | null> {
  const [row, friendOfHost] = await Promise.all([
    readSpaceMembership(db, spaceId, actor),
    isFriendOfHost(db, spaceId, actor.memberId),
  ]);
  if (row === undefined) return null;
  return {
    spacePresence: membershipRole(row, actor),
    spaceAdmission: {
      visibility: row.visibility ?? 'private',
      listed: row.listed_id != null,
      friendOfHost,
    },
  };
}
