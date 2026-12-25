import { expect, test } from 'bun:test';
import { ownAccountPrivacy } from '@libs/account-privacy-shared-ts/account-privacy-query';
import { deletionReceipts } from '@libs/account-privacy-shared-ts/deletion-receipts-query';
import { ACCOUNT_PRIVACY_TABLES } from '@libs/account-privacy-shared-ts/tables';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import {
  attachRequestReadScope,
  requestReadSharing,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';

const STAMP = '2026-12-18T00:00:00.000Z';

async function seedPrivacyDb() {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await reconcileSqliteSchema(db, registerTables(ACCOUNT_PRIVACY_TABLES));
  await db.run(sql`
    CREATE TABLE auth_account_devices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      device_id TEXT NOT NULL
    )
  `);
  await db.run(sql`
    INSERT INTO auth_account_devices (id, user_id, device_id)
    VALUES ('ad-1', 'alice', 'dev-1')
  `);
  await db.run(sql`
    INSERT INTO profile_account_privacy (
      id, owner_id, export_status, created_at, updated_at
    ) VALUES ('ap-1', 'alice', 'ready', ${STAMP}, ${STAMP})
  `);
  await db.run(sql`
    INSERT INTO profile_deletion_receipts (
      id, owner_id, confirmed_at, erase_by, cancellation_status, created_at, updated_at
    ) VALUES ('dr-1', 'alice', ${STAMP}, ${STAMP}, 'none', ${STAMP}, ${STAMP})
  `);
  return db;
}

test('ownAccountPrivacy and deletionReceipts share one SQL statement when batched together', async () => {
  const db = await seedPrivacyDb();
  try {
    let statements = 0;
    const scoped = attachRequestReadScope({
      query: (q: Sql<unknown>) => {
        statements += 1;
        return db.query(sql<Record<string, unknown>>`${q}`);
      },
    });
    requestReadSharing.setBatchQueryNames(
      scoped,
      new Set(['ownAccountPrivacy', 'deletionReceipts'])
    );
    const env = {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'dev-1',
      isAnon: false,
      now: () => new Date(STAMP),
    };
    const [privacyRes, receiptsRes] = await Promise.all([
      ownAccountPrivacy.run({ db: scoped, env }, {}),
      deletionReceipts.run({ db: scoped, env }, {}),
    ]);
    expect(statements).toBe(1);
    expect(privacyRes['profile_account_privacy']).toEqual([
      expect.objectContaining({
        id: 'ap-1',
        owner_id: 'alice',
        export_status: 'ready',
      }),
    ]);
    expect(receiptsRes['profile_deletion_receipts']).toEqual([
      expect.objectContaining({
        id: 'dr-1',
        owner_id: 'alice',
        confirmed_at: STAMP,
      }),
    ]);
  } finally {
    await db.disconnect();
  }
});
