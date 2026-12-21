import type { AccessScope } from '@libs/permissions-shared-ts/access-scope';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { SpaceActor } from './stored-space-presence';
import { membershipRole, readSpaceMembership } from './stored-space-presence';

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

export async function storedSpaceJoinScope(
  db: Pick<SqlClient, 'query'>,
  spaceId: string,
  actor: SpaceActor
): Promise<AccessScope | null> {
  const row = await readSpaceMembership(db, spaceId, actor);
  if (row === undefined) return null;
  return {
    spacePresence: membershipRole(row, actor),
    spaceAdmission: {
      visibility: row.visibility ?? 'private',
      listed: row.listed_id != null,
      friendOfHost: await areSpaceFriends(db, {
        viewerMemberId: actor.memberId,
        hostAccountId: row.host_account_id,
        hostMemberId: row.host_member_id,
      }),
    },
  };
}
