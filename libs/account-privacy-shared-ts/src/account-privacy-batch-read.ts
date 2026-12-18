import { requestReadSharing } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  DEFAULT_QUERY_LIMIT,
  type QueryCtx,
} from '@pkgs/sync-engine-shared-ts/queries-types';

type Row = Record<string, unknown>;

const ACCOUNT_PRIVACY_BUNDLE_KEY = 'account_privacy_receipts_bundle';

function shouldBundleAccountPrivacy(ctx: QueryCtx): boolean {
  const names = requestReadSharing.getBatchQueryNames(ctx.db);
  return (
    names !== undefined &&
    ctx.env.actorId.length > 0 &&
    names.has('ownAccountPrivacy') &&
    names.has('deletionReceipts')
  );
}

function accountPrivacyBundleSql(actorId: string, deviceId: string) {
  return sql<Row>`
    WITH ap AS (
      SELECT id, owner_id, created_at, updated_at, deleted_at, deletion_at,
        erase_by, erased_at, export_status, requested_at, ready_at,
        cancellation_status, legal_purpose, legal_end_condition
      FROM profile_account_privacy
      WHERE owner_id = ${actorId}
    ),
    dr AS (
      SELECT p.id, p.owner_id, p.confirmed_at, p.erase_by, p.cancellation_status,
        p.created_at, p.updated_at, p.deleted_at
      FROM profile_deletion_receipts p
      JOIN auth_account_devices d ON d.user_id = p.owner_id
      WHERE d.device_id = ${deviceId}
    ),
    payload AS (
      SELECT 'privacy' AS row_kind, id FROM ap
      UNION ALL
      SELECT 'receipt', id FROM dr
    )
    SELECT
      payload.row_kind,
      payload.id,
      COALESCE(ap.owner_id, dr.owner_id) AS owner_id,
      COALESCE(ap.created_at, dr.created_at) AS created_at,
      COALESCE(ap.updated_at, dr.updated_at) AS updated_at,
      COALESCE(ap.deleted_at, dr.deleted_at) AS deleted_at,
      COALESCE(ap.erase_by, dr.erase_by) AS erase_by,
      COALESCE(ap.cancellation_status, dr.cancellation_status) AS cancellation_status,
      ap.deletion_at, ap.erased_at, ap.export_status, ap.requested_at, ap.ready_at,
      ap.legal_purpose, ap.legal_end_condition,
      dr.confirmed_at
    FROM payload
    LEFT JOIN ap ON payload.row_kind = 'privacy' AND ap.id = payload.id
    LEFT JOIN dr ON payload.row_kind = 'receipt' AND dr.id = payload.id
    ORDER BY payload.row_kind, payload.id
  `;
}

function readBundle(ctx: QueryCtx): Promise<readonly Row[]> {
  return requestReadSharing.shareRows(
    ctx.db,
    ACCOUNT_PRIVACY_BUNDLE_KEY,
    `${ACCOUNT_PRIVACY_BUNDLE_KEY}:${ctx.env.actorId}:${ctx.env.deviceId}`,
    () =>
      ctx.db.query(accountPrivacyBundleSql(ctx.env.actorId, ctx.env.deviceId))
  );
}

function projectAccountPrivacyRows(rows: readonly Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    if (row['row_kind'] !== 'privacy') continue;
    out.push({
      id: row['id'],
      owner_id: row['owner_id'],
      created_at: row['created_at'],
      updated_at: row['updated_at'],
      deleted_at: row['deleted_at'],
      deletion_at: row['deletion_at'],
      erase_by: row['erase_by'],
      erased_at: row['erased_at'],
      export_status: row['export_status'],
      requested_at: row['requested_at'],
      ready_at: row['ready_at'],
      cancellation_status: row['cancellation_status'],
      legal_purpose: row['legal_purpose'],
      legal_end_condition: row['legal_end_condition'],
    });
  }
  return out;
}

function projectDeletionReceiptRows(rows: readonly Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    if (row['row_kind'] !== 'receipt') continue;
    out.push({
      id: row['id'],
      owner_id: row['owner_id'],
      confirmed_at: row['confirmed_at'],
      erase_by: row['erase_by'],
      cancellation_status: row['cancellation_status'],
      created_at: row['created_at'],
      updated_at: row['updated_at'],
      deleted_at: row['deleted_at'],
    });
  }
  return out;
}

export async function readOwnAccountPrivacyRows(
  ctx: QueryCtx,
  standalone: () => Promise<Row[]>
): Promise<readonly Row[]> {
  if (shouldBundleAccountPrivacy(ctx)) {
    const rows = await readBundle(ctx);
    if (rows.length <= DEFAULT_QUERY_LIMIT) {
      return projectAccountPrivacyRows(rows);
    }
  }
  return standalone();
}

export async function readDeletionReceiptRows(
  ctx: QueryCtx,
  standalone: () => Promise<Row[]>
): Promise<readonly Row[]> {
  if (shouldBundleAccountPrivacy(ctx)) {
    const rows = await readBundle(ctx);
    if (rows.length <= DEFAULT_QUERY_LIMIT) {
      return projectDeletionReceiptRows(rows);
    }
  }
  return standalone();
}
