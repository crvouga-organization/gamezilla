import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';

type IdentityPushRows = Readonly<Record<string, readonly QueryRow[]>>;

export type IdentityPushRowsReader = () => Promise<
  IdentityPushRows | undefined
>;

function redactDeletedExternalAccount(row: QueryRow): QueryRow {
  return row['deleted_at'] == null
    ? row
    : { ...row, external_id: null, metadata: null };
}

function nonEmptyRows(
  entries: readonly (readonly [string, readonly QueryRow[]])[]
): IdentityPushRows | undefined {
  const rows: Record<string, readonly QueryRow[]> = {};
  for (const [table, list] of entries) {
    if (list.length > 0) rows[table] = list;
  }
  return Object.keys(rows).length > 0 ? rows : undefined;
}

function readAuthUserRow(
  db: Pick<SqlClient, 'query'>,
  userId: string
): Promise<readonly QueryRow[]> {
  return new Promise<readonly QueryRow[]>((resolve) => {
    resolve(
      db.query(sql<QueryRow>`
    SELECT id, created_at, updated_at, is_anon, NULL AS synthetic_at, deleted_at
    FROM auth_users
    WHERE id = ${userId}
    ORDER BY id
    LIMIT 1
  `)
    );
  });
}

function readAuthDeviceRow(
  db: Pick<SqlClient, 'query'>,
  deviceId: string
): Promise<readonly QueryRow[]> {
  return new Promise<readonly QueryRow[]>((resolve) => {
    resolve(
      db.query(sql<QueryRow>`
    SELECT
      id,
      user_id,
      created_at,
      updated_at,
      platform,
      os_name,
      os_version,
      device_model_name,
      device_brand,
      device_name,
      app_version,
      app_build_number,
      user_agent,
      first_seen_at,
      last_seen_at,
      NULL AS account_id,
      deleted_at
    FROM auth_devices
    WHERE id = ${deviceId}
    ORDER BY id
    LIMIT 1
  `)
    );
  });
}

function readAccountDeviceRow(
  db: Pick<SqlClient, 'query'>,
  accountId: string,
  deviceId: string
): Promise<readonly QueryRow[]> {
  return new Promise<readonly QueryRow[]>((resolve) => {
    resolve(
      db.query(sql<QueryRow>`
    SELECT id, user_id, device_id, created_at, updated_at, deleted_at
    FROM auth_account_devices
    WHERE user_id = ${accountId} AND device_id = ${deviceId}
    ORDER BY id
    LIMIT 1
  `)
    );
  });
}

async function readExternalAccountRows(
  db: Pick<SqlClient, 'query'>,
  accountId: string
): Promise<readonly QueryRow[]> {
  const rows = await db.query(sql<QueryRow>`
    SELECT
      id,
      user_id,
      provider,
      external_id,
      metadata,
      created_at,
      updated_at,
      deleted_at
    FROM auth_external_accounts
    WHERE user_id = ${accountId}
    ORDER BY id
  `);
  return rows.map(redactDeletedExternalAccount);
}

export async function readAnonEnsurePushRows(
  db: Pick<SqlClient, 'query'>,
  userId: string,
  deviceId: string
): Promise<IdentityPushRows | undefined> {
  const [users, devices] = await Promise.all([
    readAuthUserRow(db, userId),
    readAuthDeviceRow(db, deviceId),
  ]);
  return nonEmptyRows([
    ['auth_users', users],
    ['auth_devices', devices],
  ]);
}

export async function readRefreshIdentityPushRows(
  db: Pick<SqlClient, 'query'>,
  accountId: string,
  deviceId: string
): Promise<IdentityPushRows | undefined> {
  const [users, devices, accountDevices, externalAccounts] = await Promise.all([
    readAuthUserRow(db, accountId),
    readAuthDeviceRow(db, deviceId),
    readAccountDeviceRow(db, accountId, deviceId),
    readExternalAccountRows(db, accountId),
  ]);
  return nonEmptyRows([
    ['auth_users', users],
    ['auth_devices', devices],
    ['auth_account_devices', accountDevices],
    ['auth_external_accounts', externalAccounts],
  ]);
}

export async function readSyntheticDevicePushRows(
  db: Pick<SqlClient, 'query'>,
  userId: string
): Promise<IdentityPushRows | undefined> {
  return nonEmptyRows([['auth_users', await readAuthUserRow(db, userId)]]);
}
