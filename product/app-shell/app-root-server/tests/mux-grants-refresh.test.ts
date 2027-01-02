import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import type { HubMuxIdentity } from '@platform/pubsub-websocket-server/hub-listen-only';
import { RecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { composeSubs } from '@product/app-module-shared/compose';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import { defineSubServer } from '@product/app-module-shared/server';
import { createServer } from '@product/app-root-server/create-server';
import { resolveServerPubSubGrants } from '@product/app-root-server/mux-session';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';

const ALICE_DEVICE = '0b6f6a52-5f0e-4a39-9d1c-2f7f3f1f7a10';
const GUEST_DEVICE = '22222222-2222-4222-8222-222222222222';
const DELETED_DEVICE = '11111111-1111-4111-8111-111111111111';
const ALICE: HubMuxIdentity = {
  actorId: 'acct-alice',
  deviceId: ALICE_DEVICE,
  accountId: 'acct-alice',
};

const ALICE_SESSION = {
  externalUserId: 'ext-alice',
  accountId: 'acct-alice',
  email: null,
  expiresAt: new Date(60_000),
  authenticatedAt: new Date(1_000),
  linkedAccount: { accountId: 'acct-alice', deleted: false },
};

async function seedAccounts(db: SqlClientImplBunSqlite) {
  await reconcileSqliteSchema(db, registerTables(AUTH_TABLES));
  await db.run(sql`
    INSERT INTO auth_users (id, created_at, updated_at, is_anon, deleted_at)
    VALUES (${'acct-alice'}, '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z', 0, NULL),
           (${'anon-guest'}, '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z', 1, NULL),
           (${'acct-deleted'}, '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z', 0, '1970-01-01T00:00:01.000Z')`);
  await db.run(sql`
    INSERT INTO auth_account_devices (id, created_at, updated_at, user_id, device_id)
    VALUES ('link-1', '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z', 'acct-deleted', ${DELETED_DEVICE})`);
  await db.run(sql`
    INSERT INTO auth_devices (id, created_at, updated_at, user_id)
    VALUES (${GUEST_DEVICE}, '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z', 'anon-guest')`);
}

async function createTestServer(
  db: SqlClientImplBunSqlite,
  extraTopics: () => readonly string[]
) {
  const time = createHarnessAdapters({ seed: 1, startMs: 1_000 });
  await seedAccounts(db);
  return createServer(
    {
      clock: time.clock,
      timers: time.timers,
      createId: time.createId,
      random: () => 0.5,
      seed: 1n,
      openSqlClient: async () => ({
        connect: async () => undefined,
        disconnect: async () => undefined,
        query: (q) => db.query(q),
        run: (q) => db.run(q),
        prepare: (q) => db.prepare(q),
        transaction: (fn, mode) => db.transaction(fn, mode),
      }),
      events: createInMemoryPubSub({ logger: createNoopLogger() }),
      kv: null,
      edgeCache: { match: async () => undefined, put: async () => undefined },
      blob: new ObjectStoreImplInMemory(),
      billing: null,
      secrets: new RecordSecretStore({ AUTH_SECRET: 's'.repeat(48) }),
      auth: {
        provider: 'test',
        create: async () => ({
          signInMethods: [],
          revokeProviderToken: async () => 'unavailable',
          server: {
            provider: 'test',
            verifySessionToken: async (token) =>
              token === 'valid-alice' ? ALICE_SESSION : null,
            getUser: async () => null,
            deleteUser: async () => undefined,
          },
        }),
      },
      moderation: shippedModerationRules(),
      protection: 'standard',
      adminAccountIds: [],
      featureFlags: {},
      serverUrl: 'https://api.example.test',
      skipDatabaseUrlPolicy: true,
      fetch: async () => new Response(null, { status: 204 }),
    },
    {
      app: composeSubs([]),
      servers: composeSubServers([
        defineSubServer({
          name: 'test-topics',
          pubsubTopics: async () => extraTopics(),
        }),
      ]),
    }
  );
}

test('resolveServerPubSubGrants verifies signed-in and guest sessions and fails closed on tampering or revocation', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  try {
    let dynamicTopics: readonly string[] = [];
    const server = await createTestServer(db, () => dynamicTopics);

    expect(await resolveServerPubSubGrants(server, ALICE, undefined)).toEqual({
      kind: 'retry',
      rebind: true,
    });
    expect(
      await resolveServerPubSubGrants(server, ALICE, 'valid-alice')
    ).toEqual({
      kind: 'ok',
      topics: ['user:acct-alice', 'system:client_config'],
    });

    dynamicTopics = ['room:match-42'];
    expect(
      await resolveServerPubSubGrants(server, ALICE, 'valid-alice')
    ).toEqual({
      kind: 'ok',
      topics: ['user:acct-alice', 'system:client_config', 'room:match-42'],
    });

    expect(
      await resolveServerPubSubGrants(
        server,
        { actorId: 'anon-guest', deviceId: GUEST_DEVICE, accountId: null },
        undefined
      )
    ).toEqual({
      kind: 'ok',
      topics: ['user:anon-guest', 'system:client_config', 'room:match-42'],
    });

    expect(
      await resolveServerPubSubGrants(
        server,
        { ...ALICE, actorId: 'acct-bob' },
        'valid-alice'
      )
    ).toEqual({ kind: 'revoked', reason: 'session_revoked', epoch: 0 });
    expect(
      await resolveServerPubSubGrants(
        server,
        { actorId: 'acct-alice', deviceId: GUEST_DEVICE, accountId: null },
        undefined
      )
    ).toEqual({ kind: 'revoked', reason: 'session_revoked', epoch: 0 });
    expect(
      await resolveServerPubSubGrants(server, ALICE, 'expired-or-revoked')
    ).toEqual({ kind: 'revoked', reason: 'session_revoked', epoch: 0 });
    expect(
      await resolveServerPubSubGrants(
        server,
        {
          actorId: 'acct-deleted',
          accountId: 'acct-deleted',
          deviceId: DELETED_DEVICE,
        },
        'revoked-token'
      )
    ).toEqual({ kind: 'revoked', reason: 'account_withdrawn', epoch: 0 });
    expect(
      await resolveServerPubSubGrants(
        server,
        { ...ALICE, deviceId: 'not-a-uuid' },
        'valid-alice'
      )
    ).toEqual({ kind: 'revoked', reason: 'session_revoked', epoch: 0 });
  } finally {
    await db.disconnect();
  }
});
