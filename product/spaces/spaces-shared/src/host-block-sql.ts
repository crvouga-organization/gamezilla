import sql, { type Sql } from '@platform/sql-shared/sql';

export function blockBetweenSql(viewer: string, people: Sql<unknown>) {
  return sql`EXISTS (
    SELECT 1 FROM friends_blocks AS b
    WHERE b.blocker_id = ${viewer} AND b.blocked_id IN ${people} AND b.deleted_at IS NULL
    UNION ALL
    SELECT 1 FROM friends_blocks AS b
    WHERE b.blocked_id = ${viewer} AND b.blocker_id IN ${people} AND b.deleted_at IS NULL
  )`;
}

export function filterBlockedHostsSql(viewer: string) {
  return sql`LEFT JOIN friends_blocks AS outgoing ON outgoing.blocker_id = ${viewer}
      AND outgoing.blocked_id IN (s.host_account_id,s.host_member_id) AND outgoing.deleted_at IS NULL
    LEFT JOIN friends_blocks AS incoming ON incoming.blocked_id = ${viewer}
      AND incoming.blocker_id IN (s.host_account_id,s.host_member_id) AND incoming.deleted_at IS NULL
    WHERE outgoing.blocker_id IS NULL AND incoming.blocked_id IS NULL`;
}

export function visibleHostSql(viewer: string) {
  return sql`NOT ${blockBetweenSql(viewer, sql`(s.host_account_id,s.host_member_id)`)}`;
}
