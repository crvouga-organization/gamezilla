import { friendIdsForMemberSql } from '@libs/spaces-shared-ts/actor-visible-spaces-sql';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';

export type LiveSpaceIdRow = {
  readonly id: string;
  readonly hosted_by_viewer: number;
};

export function sharedLiveSpaceIdsSql(args: {
  readonly memberId: string;
  readonly deviceId: string;
}): Sql<LiveSpaceIdRow> {
  return sql<LiveSpaceIdRow>`
    WITH friends AS (
      ${friendIdsForMemberSql(args.memberId)}
    )
    SELECT spaces.id, CASE WHEN
      COALESCE(NULLIF(spaces.host_member_id, ''), NULLIF(spaces.host_account_id, '')) = ${args.memberId}
      OR (NULLIF(spaces.host_member_id, '') IS NULL AND NULLIF(spaces.host_account_id, '') IS NULL
          AND NULLIF(spaces.host_id, '') = ${args.deviceId})
      THEN 1 ELSE 0 END AS hosted_by_viewer
    FROM spaces
    WHERE (spaces.stopped_at IS NULL AND spaces.ended_at IS NULL)
      AND spaces.deleted_at IS NULL
      AND (
        spaces.host_member_id = ${args.memberId}
        OR spaces.host_account_id = ${args.memberId}
        OR spaces.id IN (
          SELECT spaces_users.space_id
          FROM spaces_users
          WHERE spaces_users.user_id = ${args.memberId} AND spaces_users.deleted_at IS NULL
        )
        OR spaces.host_account_id IN (SELECT friends.friend_id FROM friends)
        OR spaces.host_member_id IN (SELECT friends.friend_id FROM friends)
        OR spaces.id IN (
          SELECT spaces_users.space_id
          FROM spaces_users
          WHERE spaces_users.deleted_at IS NULL
            AND spaces_users.joined = ${true}
            AND spaces_users.user_id IN (SELECT friends.friend_id FROM friends)
        )
      )
    ORDER BY spaces.created_at DESC, spaces.id
  `;
}

export const STOPPED_SPACES_SHOWN = 20;

export function stoppedHostedSpaceIdsSql(args: {
  readonly memberId: string;
}): Sql<{ readonly id: string }> {
  return sql<{ readonly id: string }>`
    SELECT id
    FROM spaces
    WHERE (stopped_at IS NOT NULL OR ended_at IS NOT NULL)
      AND deleted_at IS NULL
      AND (
        host_member_id = ${args.memberId}
        OR host_account_id = ${args.memberId}
      )
    ORDER BY COALESCE(stopped_at, ended_at) DESC, id
    LIMIT ${STOPPED_SPACES_SHOWN}
  `;
}
