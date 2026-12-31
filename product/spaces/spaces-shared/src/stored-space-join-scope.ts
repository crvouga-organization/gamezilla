import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { AccessScope } from '@product/permissions-shared/access-scope';
import type { SpaceActor } from '@product/space-membership-shared/stored-space-presence';
import {
  membershipRole,
  readSpaceMembership,
} from '@product/space-membership-shared/stored-space-presence';
import { visibleHostSql } from './host-block-sql';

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

async function hostRelationship(
  db: Pick<SqlClient, 'query'>,
  spaceId: string,
  memberId: string
) {
  const [row] = await db.query(sql<{ friend_id: string | null }>`
    SELECT f.id AS friend_id FROM spaces AS s
    LEFT JOIN friends_friendships AS f ON f.deleted_at IS NULL AND (
      (f.user_low = ${memberId} AND f.user_high IN (s.host_account_id, s.host_member_id))
      OR (f.user_high = ${memberId} AND f.user_low IN (s.host_account_id, s.host_member_id))
    )
    WHERE s.id = ${spaceId} AND ${visibleHostSql(memberId)}
    LIMIT 1`);
  return row;
}

export async function storedSpaceJoinScope(
  db: Pick<SqlClient, 'query'>,
  spaceId: string,
  actor: SpaceActor
): Promise<AccessScope | null> {
  const [row, relationship] = await Promise.all([
    readSpaceMembership(db, spaceId, actor),
    hostRelationship(db, spaceId, actor.memberId),
  ]);
  if (row === undefined || !relationship) return null;
  return {
    spacePresence: membershipRole(row, actor),
    spaceAdmission: {
      visibility: row.visibility ?? 'private',
      listed: row.listed_id != null,
      friendOfHost: relationship.friend_id != null,
    },
  };
}
