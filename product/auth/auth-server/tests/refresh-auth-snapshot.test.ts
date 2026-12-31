import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { AuthUser } from '@platform/sign-in-shared/auth-user';
import type { VerifiedSession } from '@platform/sign-in-shared/verified-session';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AuthSnapshotRefresher } from '@product/auth-server/refresh-auth-snapshot';
import { AUTH_TABLES } from '@product/auth-shared/tables';

const adapters = createHarnessAdapters({ seed: 1 });

const PRIMARY_AUTH_PROVIDER = 'idp';

const AUTH_SERVER: AuthServerPort = {
  provider: PRIMARY_AUTH_PROVIDER,
  deleteUser: () =>
    Promise.reject(new Error('deleteUser is outside this fixture')),
  verifySessionToken: () =>
    Promise.reject(new Error('the refresher is given a verified session')),
  getUser: () => Promise.reject(new Error('the refresher is given the user')),
};

async function migrateAuthTables(db: SqlClient): Promise<void> {
  await reconcileSqliteSchema(db, registerTables([...AUTH_TABLES]));
  await reconcileSqliteSchema(db, syncEngineServerSchema);
}

async function openAuthDb(): Promise<SqlClient> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await migrateAuthTables(db);
  return db;
}

async function readPrimaryAuthExternalAccount(
  db: SqlClient,
  accountId: string
): Promise<
  | {
      external_id: string | null;
      metadata: string | null;
    }
  | undefined
> {
  const rows = await db.query(sql<{
    external_id: string | null;
    metadata: string | null;
  }>`
    SELECT external_id, metadata
    FROM auth_external_accounts
    WHERE user_id = ${accountId}
      AND provider = ${PRIMARY_AUTH_PROVIDER}
    LIMIT 1
  `);
  return rows[0];
}

async function readDeviceUserId(
  db: SqlClient,
  deviceId: string
): Promise<string | null> {
  const rows = await db.query(sql<{ user_id: string | null }>`
    SELECT user_id
    FROM auth_devices
    WHERE id = ${deviceId}
  `);
  return rows[0]?.user_id ?? null;
}

async function readDevice(
  db: SqlClient,
  deviceId: string
): Promise<{ platform: string | null } | null> {
  const rows = await db.query(sql<{ platform: string | null }>`
    SELECT platform
    FROM auth_devices
    WHERE id = ${deviceId}
  `);
  return rows[0] ?? null;
}

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const EXTERNAL_USER_ID = 'user_external_1';

const AUTH_USER: AuthUser = {
  externalUserId: EXTERNAL_USER_ID,
  email: 'alice@example.com',
  displayName: null,
  avatarUrl: null,
  identities: [],
};

const DEVICE_ATTRS: Record<string, string | null> = {
  platform: 'web',
  os_name: 'macOS',
  os_version: '14.0',
  app_version: '1.0.0',
};

const SESSION: VerifiedSession = {
  externalUserId: EXTERNAL_USER_ID,
  accountId: null,
  email: 'alice@example.com',
  expiresAt: null,
  authenticatedAt: null,
};

const REFRESH_INPUTS = {
  session: SESSION,
  user: AUTH_USER,
  accountId: ACCOUNT_ID,
  deviceId: DEVICE_ID,
  deviceAttributes: DEVICE_ATTRS,
  now: adapters.clock.now,
  createId: adapters.createId,
};

describe('AuthSnapshotRefresher mirroring', () => {
  let sqlClient: SqlClient;

  beforeEach(async () => {
    sqlClient = await openAuthDb();
  });

  afterEach(async () => {
    await sqlClient.disconnect();
  });

  test('mirrors primary auth external account and binds device on first run', async () => {
    await new AuthSnapshotRefresher(sqlClient, AUTH_SERVER).refresh(
      REFRESH_INPUTS
    );

    const primary = await readPrimaryAuthExternalAccount(sqlClient, ACCOUNT_ID);
    expect(primary?.external_id).toBe(EXTERNAL_USER_ID);
    expect(
      JSON.parse(
        present(present(primary, 'primary').metadata, 'primary!.metadata')
      )
    ).toMatchObject({ email: 'alice@example.com' });
    expect(await readDeviceUserId(sqlClient, DEVICE_ID)).toBe(ACCOUNT_ID);
    expect((await readDevice(sqlClient, DEVICE_ID))?.platform).toBe('web');
  });

  test('idempotent: running twice yields one external_account and one device row', async () => {
    const refresher = new AuthSnapshotRefresher(sqlClient, AUTH_SERVER);

    await refresher.refresh(REFRESH_INPUTS);
    await refresher.refresh(REFRESH_INPUTS);

    const rows = await sqlClient.query(sql<{ external_id: string }>`
      SELECT external_id
      FROM auth_external_accounts
      WHERE provider = ${PRIMARY_AUTH_PROVIDER}
    `);
    expect(rows).toHaveLength(1);
    expect(await readDevice(sqlClient, DEVICE_ID)).not.toBeNull();
  });
});

describe('AuthSnapshotRefresher external accounts', () => {
  let sqlClient: SqlClient;

  beforeEach(async () => {
    sqlClient = await openAuthDb();
  });

  afterEach(async () => {
    await sqlClient.disconnect();
  });

  test('updates primary auth metadata without removing other external_account rows', async () => {
    const now = new Date(adapters.clock.now()).toISOString();
    await sqlClient.run(sql<void>`
      INSERT INTO auth_external_accounts (
        id,
        user_id,
        provider,
        external_id,
        metadata,
        created_at
      )
      VALUES (${'billing:cus_1'}, ${ACCOUNT_ID}, ${'billing'}, ${'cus_1'}, ${'{}'}, ${now})
    `);

    await new AuthSnapshotRefresher(sqlClient, AUTH_SERVER).refresh({
      ...REFRESH_INPUTS,
      session: { ...SESSION, email: null },
    });

    const billingRows = await sqlClient.query(sql<{
      external_id: string | null;
    }>`
      SELECT external_id
      FROM auth_external_accounts
      WHERE user_id = ${ACCOUNT_ID}
        AND provider = ${'billing'}
    `);
    expect(billingRows[0]?.external_id).toBe('cus_1');

    const primaryRows = await sqlClient.query(sql<{ metadata: string }>`
      SELECT metadata
      FROM auth_external_accounts
      WHERE user_id = ${ACCOUNT_ID}
        AND provider = ${PRIMARY_AUTH_PROVIDER}
    `);
    expect(
      JSON.parse(present(primaryRows[0], 'primaryRows[0]').metadata)
    ).toMatchObject({ email: 'alice@example.com' });
  });
});

describe('AuthSnapshotRefresher failures', () => {
  let sqlClient: SqlClient;

  beforeEach(async () => {
    sqlClient = await openAuthDb();
  });

  afterEach(async () => {
    await sqlClient.disconnect();
  });

  test('binds the device when the user could not be read', async () => {
    await new AuthSnapshotRefresher(sqlClient, AUTH_SERVER).refresh({
      ...REFRESH_INPUTS,
      user: null,
    });

    expect(
      (await readPrimaryAuthExternalAccount(sqlClient, ACCOUNT_ID))?.external_id
    ).toBe(EXTERNAL_USER_ID);
    expect(await readDeviceUserId(sqlClient, DEVICE_ID)).toBe(ACCOUNT_ID);
    expect(await readDevice(sqlClient, DEVICE_ID)).not.toBeNull();
  });
});

describe('AuthSnapshotRefresher device moves', () => {
  let sqlClient: SqlClient;

  beforeEach(async () => {
    sqlClient = await openAuthDb();
  });

  afterEach(async () => {
    await sqlClient.disconnect();
  });

  test('signing the device into another account takes it off the first', async () => {
    const OTHER_ACCOUNT_ID = '33333333-3333-4333-8333-333333333333';
    for (const id of [ACCOUNT_ID, OTHER_ACCOUNT_ID]) {
      await sqlClient.run(sql`
        INSERT INTO auth_users (id, created_at, updated_at, is_anon)
        VALUES (${id}, '2026-01-01T00:00:00.000Z',
          '2026-01-01T00:00:00.000Z', false)
      `);
    }
    const refresher = new AuthSnapshotRefresher(sqlClient, AUTH_SERVER);
    const signInAs = (accountId: string) =>
      refresher.refresh({ ...REFRESH_INPUTS, accountId });

    expect(await signInAs(ACCOUNT_ID)).toEqual({
      leftAccountIds: [],
      numbers: new Map([[`user:${ACCOUNT_ID}`, '1']]),
    });
    expect(await signInAs(OTHER_ACCOUNT_ID)).toEqual({
      leftAccountIds: [ACCOUNT_ID],
      numbers: new Map([
        [`user:${ACCOUNT_ID}`, '2'],
        [`user:${OTHER_ACCOUNT_ID}`, '1'],
      ]),
    });

    const rows = await sqlClient.query(sql<{
      user_id: string;
      deleted_at: string | null;
    }>`
      SELECT user_id, deleted_at FROM auth_account_devices
      WHERE device_id = ${DEVICE_ID}
      ORDER BY user_id
    `);
    expect(rows.map((row) => [row.user_id, row.deleted_at === null])).toEqual([
      [ACCOUNT_ID, false],
      [OTHER_ACCOUNT_ID, true],
    ]);
  });
});

describe('AuthSnapshotRefresher query efficiency', () => {
  let sqlClient: SqlClient;

  beforeEach(async () => {
    sqlClient = await openAuthDb();
  });

  afterEach(async () => {
    await sqlClient.disconnect();
  });

  test('reads auth_devices once and batches OAuth provider mirror lookups into a single query', async () => {
    const queries: string[] = [];
    const observeQuery = (inner: SqlClient): SqlClient => ({
      ...inner,
      query: (q) => {
        queries.push(q.sql);
        return inner.query(q);
      },
    });
    const observed: SqlClient = {
      ...observeQuery(sqlClient),
      transaction: (fn, mode) =>
        sqlClient.transaction((tx) => fn(observeQuery(tx)), mode),
    };
    const refresher = new AuthSnapshotRefresher(observed, AUTH_SERVER);

    await refresher.refresh({
      ...REFRESH_INPUTS,
      user: {
        ...AUTH_USER,
        identities: [
          {
            provider: 'google',
            providerUserId: 'google-sub-1',
            email: 'alice@example.com',
            emailVerified: true,
            isPrivateEmail: false,
            emailForwarding: false,
            name: 'Alice',
            linkedAt: '2026-01-01T00:00:00.000Z',
            lastSignInAt: null,
          },
        ],
      },
    });

    const deviceReads = queries.filter((text) =>
      text.includes('FROM auth_devices')
    );
    const externalReads = queries.filter((text) =>
      text.includes('FROM auth_external_accounts')
    );
    expect(deviceReads).toHaveLength(1);
    expect(externalReads).toHaveLength(2);
    expect(externalReads.some((text) => text.includes('provider IN ('))).toBe(
      true
    );
  });
});

function countingDeviceSqlClient(db: SqlClient) {
  const deviceSelects: string[] = [];
  const deviceUpdates: string[] = [];
  const recordQuery = (q: Parameters<SqlClient['query']>[0]) => {
    if (q.sql.includes('FROM auth_devices')) deviceSelects.push(q.sql);
  };
  const recordRun = (q: Parameters<SqlClient['run']>[0]) => {
    if (q.sql.includes('UPDATE auth_devices')) deviceUpdates.push(q.sql);
  };
  const wrapTx = (inner: SqlClient): SqlClient => ({
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => {
      recordQuery(q);
      return inner.query(q);
    },
    run: (q) => {
      recordRun(q);
      return inner.run(q);
    },
    transaction: (fn, mode) => inner.transaction(fn, mode),
  });
  const client: SqlClient = {
    ...wrapTx(db),
    transaction: (fn, mode) => db.transaction((tx) => fn(wrapTx(tx)), mode),
  };
  return { client, deviceSelects, deviceUpdates };
}

describe('AuthSnapshotRefresher device write throttling', () => {
  let sqlClient: SqlClient;

  beforeEach(async () => {
    sqlClient = await openAuthDb();
  });

  afterEach(async () => {
    await sqlClient.disconnect();
  });

  test('reads auth_devices once and skips UPDATE when owner and metadata are unchanged within 5 minutes', async () => {
    let nowMs = Date.UTC(2026, 0, 1, 0, 0, 0);
    const { client, deviceSelects, deviceUpdates } =
      countingDeviceSqlClient(sqlClient);
    const refresher = new AuthSnapshotRefresher(client, AUTH_SERVER);
    await refresher.refresh({ ...REFRESH_INPUTS, now: () => nowMs });
    expect(deviceSelects).toHaveLength(1);
    expect(deviceUpdates).toHaveLength(0);

    deviceSelects.length = 0;
    nowMs += 60_000;
    await refresher.refresh({ ...REFRESH_INPUTS, now: () => nowMs });
    expect(deviceSelects).toHaveLength(1);
    expect(deviceUpdates).toHaveLength(0);

    nowMs += 4 * 60_000;
    await refresher.refresh({ ...REFRESH_INPUTS, now: () => nowMs });
    expect(deviceUpdates).toHaveLength(1);
  });

  test('updates auth_devices when attributes change or first_seen_at/last_seen_at are missing', async () => {
    let nowMs = Date.UTC(2026, 0, 1, 0, 0, 0);
    const { client, deviceUpdates } = countingDeviceSqlClient(sqlClient);
    const refresher = new AuthSnapshotRefresher(client, AUTH_SERVER);
    await refresher.refresh({ ...REFRESH_INPUTS, now: () => nowMs });

    nowMs += 10_000;
    await refresher.refresh({
      ...REFRESH_INPUTS,
      deviceAttributes: { ...DEVICE_ATTRS, app_version: '2.0.0' },
      now: () => nowMs,
    });
    expect(deviceUpdates).toHaveLength(1);

    await sqlClient.run(
      sql`UPDATE auth_devices SET first_seen_at = ${null} WHERE id = ${DEVICE_ID}`
    );
    nowMs += 10_000;
    await refresher.refresh({
      ...REFRESH_INPUTS,
      deviceAttributes: { ...DEVICE_ATTRS, app_version: '2.0.0' },
      now: () => nowMs,
    });
    expect(deviceUpdates).toHaveLength(2);

    await sqlClient.run(
      sql`UPDATE auth_devices SET last_seen_at = ${null} WHERE id = ${DEVICE_ID}`
    );
    nowMs += 10_000;
    await refresher.refresh({
      ...REFRESH_INPUTS,
      deviceAttributes: { ...DEVICE_ATTRS, app_version: '2.0.0' },
      now: () => nowMs,
    });
    expect(deviceUpdates).toHaveLength(3);
  });
});
