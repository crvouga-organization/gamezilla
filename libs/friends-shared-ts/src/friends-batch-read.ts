import { requestReadSharing } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  DEFAULT_QUERY_LIMIT,
  type QueryCtx,
} from '@pkgs/sync-engine-shared-ts/queries-types';

type Row = Record<string, unknown>;

const FRIENDS_META_BUNDLE_KEY = 'friends_requests_blocks_bundle';

function shouldBundleRequestsAndBlocks(ctx: QueryCtx): boolean {
  const names = requestReadSharing.getBatchQueryNames(ctx.db);
  return (
    names !== undefined &&
    ctx.env.actorId.length > 0 &&
    names.has('friendRequests') &&
    names.has('userBlocks')
  );
}

function requestsAndBlocksSql(actor: string) {
  return sql<Row>`
    WITH r AS (
      SELECT id, from_user_id, to_user_id, status,
        created_at, updated_at, responded_at, deleted_at
      FROM friends_requests
      WHERE from_user_id = ${actor}
      UNION
      SELECT id, from_user_id, to_user_id, status,
        created_at, updated_at, responded_at, deleted_at
      FROM friends_requests
      WHERE to_user_id = ${actor}
    ),
    b AS (
      SELECT id, blocker_id, blocked_id, created_at, deleted_at
      FROM friends_blocks
      WHERE blocker_id = ${actor}
      UNION
      SELECT id, blocker_id, blocked_id, created_at, deleted_at
      FROM friends_blocks
      WHERE blocked_id = ${actor}
    ),
    payload AS (
      SELECT 'request' AS row_kind, id FROM r
      UNION ALL
      SELECT 'block', id FROM b
    )
    SELECT
      payload.row_kind,
      payload.id,
      COALESCE(r.created_at, b.created_at) AS created_at,
      COALESCE(r.deleted_at, b.deleted_at) AS deleted_at,
      r.from_user_id, r.to_user_id, r.status, r.updated_at, r.responded_at,
      b.blocker_id, b.blocked_id
    FROM payload
    LEFT JOIN r ON payload.row_kind = 'request' AND r.id = payload.id
    LEFT JOIN b ON payload.row_kind = 'block' AND b.id = payload.id
    ORDER BY
      payload.row_kind,
      CASE
        WHEN COALESCE(r.deleted_at, b.deleted_at) IS NULL
          AND COALESCE(r.status, 'pending') = 'pending'
        THEN 0
        ELSE 1
      END,
      COALESCE(r.created_at, b.created_at) DESC,
      payload.id
  `;
}

function readBundle(ctx: QueryCtx): Promise<readonly Row[]> {
  return requestReadSharing.shareRows(
    ctx.db,
    FRIENDS_META_BUNDLE_KEY,
    `${FRIENDS_META_BUNDLE_KEY}:${ctx.env.actorId}`,
    () => ctx.db.query(requestsAndBlocksSql(ctx.env.actorId))
  );
}

function projectRequestRows(rows: readonly Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    if (row['row_kind'] !== 'request') continue;
    out.push({
      id: row['id'],
      from_user_id: row['from_user_id'],
      to_user_id: row['to_user_id'],
      status: row['status'],
      created_at: row['created_at'],
      updated_at: row['updated_at'],
      responded_at: row['responded_at'],
      deleted_at: row['deleted_at'],
    });
  }
  return out;
}

function projectBlockRows(rows: readonly Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    if (row['row_kind'] !== 'block') continue;
    out.push({
      id: row['id'],
      blocker_id: row['blocker_id'],
      blocked_id: row['blocked_id'],
      created_at: row['created_at'],
      deleted_at: row['deleted_at'],
    });
  }
  return out;
}

export async function readFriendRequestRows(
  ctx: QueryCtx,
  standalone: () => Promise<Row[]>
): Promise<readonly Row[]> {
  if (shouldBundleRequestsAndBlocks(ctx)) {
    const rows = await readBundle(ctx);
    if (rows.length <= DEFAULT_QUERY_LIMIT) return projectRequestRows(rows);
  }
  return standalone();
}

export async function readUserBlockRows(
  ctx: QueryCtx,
  standalone: () => Promise<Row[]>
): Promise<readonly Row[]> {
  if (shouldBundleRequestsAndBlocks(ctx)) {
    const rows = await readBundle(ctx);
    if (rows.length <= DEFAULT_QUERY_LIMIT) return projectBlockRows(rows);
  }
  return standalone();
}
