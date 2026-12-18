import { requestReadSharing } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  DEFAULT_QUERY_LIMIT,
  type QueryCtx,
} from '@pkgs/sync-engine-shared-ts/queries-types';

type Row = Record<string, unknown>;

const AUTH_BUNDLE_KEY = 'own_auth_bundle';

function shouldBundleAuth(ctx: QueryCtx): boolean {
  const names = requestReadSharing.getBatchQueryNames(ctx.db);
  return (
    names !== undefined &&
    ctx.env.actorId.length > 0 &&
    names.has('ownUser') &&
    names.has('ownAccountDevices')
  );
}

function ownAuthBundleSql(actorId: string, deviceId: string) {
  return sql<Row>`
    WITH u AS (
      SELECT id, created_at, is_anon, deleted_at
      FROM auth_users
      WHERE id = ${actorId}
    ),
    ad AS (
      SELECT id, user_id, device_id, created_at, updated_at, deleted_at
      FROM auth_account_devices
      WHERE user_id = ${actorId}
      UNION
      SELECT id, user_id, device_id, created_at, updated_at, deleted_at
      FROM auth_account_devices
      WHERE device_id = ${deviceId}
    ),
    payload AS (
      SELECT 'user' AS row_kind, id FROM u
      UNION ALL
      SELECT 'account_device', id FROM ad
    )
    SELECT
      payload.row_kind,
      payload.id,
      COALESCE(u.created_at, ad.created_at) AS created_at,
      COALESCE(u.deleted_at, ad.deleted_at) AS deleted_at,
      u.is_anon,
      ad.user_id,
      ad.device_id,
      ad.updated_at
    FROM payload
    LEFT JOIN u ON payload.row_kind = 'user' AND u.id = payload.id
    LEFT JOIN ad ON payload.row_kind = 'account_device' AND ad.id = payload.id
    ORDER BY payload.row_kind, payload.id
  `;
}

function readAuthBundle(ctx: QueryCtx): Promise<readonly Row[]> {
  return requestReadSharing.shareRows(
    ctx.db,
    AUTH_BUNDLE_KEY,
    `${AUTH_BUNDLE_KEY}:${ctx.env.actorId}:${ctx.env.deviceId}`,
    () => ctx.db.query(ownAuthBundleSql(ctx.env.actorId, ctx.env.deviceId))
  );
}

function projectUserRows(rows: readonly Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    if (row['row_kind'] !== 'user') continue;
    out.push({
      id: row['id'],
      created_at: row['created_at'],
      is_anon: row['is_anon'],
      deleted_at: row['deleted_at'],
    });
  }
  return out;
}

function projectAccountDeviceRows(rows: readonly Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    if (row['row_kind'] !== 'account_device') continue;
    out.push({
      id: row['id'],
      user_id: row['user_id'],
      device_id: row['device_id'],
      created_at: row['created_at'],
      updated_at: row['updated_at'],
      deleted_at: row['deleted_at'],
    });
  }
  return out;
}

export async function readOwnUserRows(
  ctx: QueryCtx,
  standalone: () => Promise<Row[]>
): Promise<readonly Row[]> {
  if (shouldBundleAuth(ctx)) {
    const rows = await readAuthBundle(ctx);
    if (rows.length <= DEFAULT_QUERY_LIMIT) return projectUserRows(rows);
  }
  return standalone();
}

export async function readOwnAccountDeviceRows(
  ctx: QueryCtx,
  standalone: () => Promise<Row[]>
): Promise<readonly Row[]> {
  if (shouldBundleAuth(ctx)) {
    const rows = await readAuthBundle(ctx);
    if (rows.length <= DEFAULT_QUERY_LIMIT) {
      return projectAccountDeviceRows(rows);
    }
  }
  return standalone();
}
