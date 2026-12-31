import sql from '@platform/sql-shared/sql';

function hostBlockSql(viewer: string) {
  return sql`host_block.deleted_at IS NULL AND (
      (host_block.blocker_id = ${viewer} AND host_block.blocked_id IN (s.host_account_id,s.host_member_id))
      OR (host_block.blocked_id = ${viewer} AND host_block.blocker_id IN (s.host_account_id,s.host_member_id))
    )`;
}

export function hostBlockJoinSql(viewer: string) {
  return sql`LEFT JOIN friends_blocks AS host_block ON ${hostBlockSql(viewer)}`;
}

export function visibleHostSql(viewer: string) {
  return sql`NOT EXISTS (SELECT 1 FROM friends_blocks AS host_block WHERE ${hostBlockSql(viewer)})`;
}
