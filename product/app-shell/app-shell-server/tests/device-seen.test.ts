import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AuthSnapshotRefresher } from '@product/auth-server/refresh-auth-snapshot';
import { AUTH_TABLES } from '@product/auth-shared/tables';

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const DEVICE = '22222222-2222-4222-8222-222222222222';
const MINUTE_MS = 60_000;
const FIRST_VISIT = Date.parse('2026-12-01T08:30:00.123Z');

const UNUSED = (): Promise<never> =>
  Promise.reject(new Error('the sign-in service is outside this test'));

async function openDevices() {
  const db = SqlClientImplEmulatesPostgres.open({ seed: 1 });
  await db.connect();
  await reconcilePostgresSchema(
    db,
    registerTables([...AUTH_TABLES]),
    db.dbScope
  );
  await reconcilePostgresSchema(db, syncEngineServerSchema, db.dbScope);
  const refresher = new AuthSnapshotRefresher(db, {
    provider: 'idp',
    deleteUser: UNUSED,
    getUser: UNUSED,
    verifySessionToken: UNUSED,
  });
  const { createId } = createHarnessAdapters({ seed: 1 });
  const visit = async (at: number) => {
    await refresher.refresh({
      session: {
        externalUserId: 'person-at-the-sign-in-service',
        accountId: ACCOUNT,
        email: 'alice@example.com',
        expiresAt: null,
        authenticatedAt: null,
      },
      user: null,
      accountId: ACCOUNT,
      deviceId: DEVICE,
      deviceAttributes: { platform: 'web' },
      now: () => at,
      createId,
    });
    const [device] = await db.query(
      sql<{
        first_seen_at: string;
        last_seen_at: string;
      }>`SELECT first_seen_at, last_seen_at FROM auth_devices WHERE id = ${DEVICE}`
    );
    const { first_seen_at, last_seen_at } = present(device, 'device');
    return {
      firstSeen: new Date(first_seen_at).getTime(),
      lastSeen: new Date(last_seen_at).getTime(),
    };
  };
  return { db, visit };
}

// regression: a-device-forgot-when-it-was-first-seen
test('a device that returns keeps the time it was first seen', async () => {
  const { db, visit } = await openDevices();
  const firstVisit = { firstSeen: FIRST_VISIT, lastSeen: FIRST_VISIT };
  expect(await visit(FIRST_VISIT)).toEqual(firstVisit);
  expect(await visit(FIRST_VISIT + MINUTE_MS)).toEqual(firstVisit);

  const later = FIRST_VISIT + 60 * MINUTE_MS;
  expect(await visit(later)).toEqual({
    firstSeen: FIRST_VISIT,
    lastSeen: later,
  });
  await db.disconnect();
});
