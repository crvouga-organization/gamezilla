import { afterEach, expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AuthApiRoutes } from '@product/auth-server/auth-routes';
import {
  recordChangedAuthUser,
  registerChangedAuthUserConsumer,
} from '@product/auth-server/changed-auth-user-consumer';
import { LinkedIdentityMirror } from '@product/auth-server/linked-identity-mirror';
import {
  type AuthRevocationPublisher,
  registerAuthRevocationPublisher,
} from '@product/auth-shared/account-privacy';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { ANON_ID_HEADER } from '@product/auth-shared/auth-context';
import {
  BearerAuthResolver,
  clearBearerAccountCache,
} from '@product/auth-shared/bearer-resolve';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import {
  AUTH_REVOCATION_EVENT_TYPE,
  AUTH_REVOCATION_TOPIC,
} from '@product/auth-shared/topic-map';
import { UnauthorizedError } from '@product/auth-shared/unauthorized-error';
import { Hono } from 'hono';
import {
  APPLE,
  authServerListing,
  EXTERNAL_USER,
  GOOGLE,
  openChangedAuthUser,
} from './changed-auth-user-fixture';

const DEVICE_ID = '11111111-1111-4111-8111-111111111120';
const ACCOUNT_ID = '22222222-2222-4222-8222-222222222220';
const OTHER_ACCOUNT_ID = '33333333-3333-4333-8333-333333333320';

function serverForToken(
  externalIdByToken: Readonly<Record<string, string>>
): AuthServerPort {
  return {
    provider: 'idp',
    verifySessionToken: async (token) => {
      const externalUserId = externalIdByToken[token];
      if (externalUserId === undefined) return null;
      return {
        externalUserId,
        accountId: null,
        email: null,
        expiresAt: null,
        authenticatedAt: null,
        synthetic: false,
      };
    },
    getUser: async () => null,
    deleteUser: async () => {},
  };
}

const SIGNED_IN: AuthServerPort = serverForToken({
  tok: 'ext-route-user',
  'tok-other': 'ext-other-user',
});

afterEach(() => {
  clearBearerAccountCache();
  registerAuthRevocationPublisher(null);
});

function recordingPublisher() {
  const published: Array<{ readonly topic: string; readonly data: unknown }> =
    [];
  const publisher: AuthRevocationPublisher = {
    publish: (topic, data) => {
      published.push({ topic, data });
    },
  };
  return { publisher, published };
}

async function openSeededRouteApp(args: {
  readonly seed: number;
  readonly startMs: number;
  readonly publisher?: AuthRevocationPublisher;
}) {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileOutbox(db);
  await reconcileSqliteSchema(db, registerTables(AUTH_TABLES));
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  const ports = createHarnessAdapters({
    seed: args.seed,
    startMs: args.startMs,
  });
  const routes = new AuthApiRoutes(
    ports.clock,
    ports.createId,
    undefined,
    args.publisher
  );
  const app = new Hono<ApiHonoEnv>()
    .onError((err, c) =>
      err instanceof UnauthorizedError
        ? c.json({ error: err.message }, 401)
        : c.json({ error: 'internal' }, 500)
    )
    .use('*', async (c, next) => {
      c.set('sqlClient', db);
      c.set('authServer', SIGNED_IN);
      await next();
    })
    .route('/api', routes.build());
  await db.run(sql`INSERT INTO auth_users (id) VALUES (${ACCOUNT_ID})`);
  await db.run(
    sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
        VALUES (${'idp:ext-route-user'}, ${ACCOUNT_ID}, ${'idp'}, ${'ext-route-user'})`
  );
  return { db, ports, app };
}

test('signing out via /identity/anon/ensure invalidates bearer cache and publishes revocation for left accounts', async () => {
  const { publisher, published } = recordingPublisher();
  const { db, ports, app } = await openSeededRouteApp({
    seed: 10,
    startMs: 50_000,
    publisher,
  });
  try {
    const refreshRes = await app.request(
      'http://api.test/api/identity/refresh',
      {
        method: 'POST',
        headers: { [ANON_ID_HEADER]: DEVICE_ID, Authorization: 'Bearer tok' },
        body: '{}',
      }
    );
    expect(refreshRes.status).toBe(200);

    const resolver = new BearerAuthResolver(db, SIGNED_IN, ports);
    expect(await resolver.buildAppAuthContext('tok', DEVICE_ID)).toMatchObject({
      'auth/account-id': ACCOUNT_ID,
    });

    await db.run(
      sql`UPDATE auth_users SET deleted_at = ${'2026-01-01T00:00:00.000Z'} WHERE id = ${ACCOUNT_ID}`
    );

    const ensureRes = await app.request(
      'http://api.test/api/identity/anon/ensure',
      {
        method: 'POST',
        headers: { [ANON_ID_HEADER]: DEVICE_ID },
        body: JSON.stringify({ forceNew: true }),
      }
    );
    expect(ensureRes.status).toBe(200);
    expect(published).toEqual([
      {
        topic: AUTH_REVOCATION_TOPIC(ACCOUNT_ID),
        data: {
          type: AUTH_REVOCATION_EVENT_TYPE,
          accountId: ACCOUNT_ID,
          reason: 'signed_out',
          issuedAtMs: 50_000,
        },
      },
    ]);
    expect(await resolver.buildAppAuthContext('tok', DEVICE_ID)).toBeNull();
  } finally {
    await db.disconnect();
  }
});

test('/identity/refresh bypasses bearer cache and rejects a deleted account immediately', async () => {
  const { db, ports, app } = await openSeededRouteApp({
    seed: 11,
    startMs: 60_000,
  });
  try {
    expect(
      await new BearerAuthResolver(db, SIGNED_IN, ports).buildAppAuthContext(
        'tok',
        DEVICE_ID
      )
    ).toMatchObject({ 'auth/account-id': ACCOUNT_ID });

    await db.run(
      sql`UPDATE auth_users SET deleted_at = ${'2026-01-01T00:00:00.000Z'} WHERE id = ${ACCOUNT_ID}`
    );

    const res = await app.request('http://api.test/api/identity/refresh', {
      method: 'POST',
      headers: { [ANON_ID_HEADER]: DEVICE_ID, Authorization: 'Bearer tok' },
      body: '{}',
    });
    expect(res.status).toBe(401);
  } finally {
    await db.disconnect();
  }
});

test('changed auth user resync invalidates bearer cache and publishes session_revoked or identity_unlinked', async () => {
  const h = await openChangedAuthUser();
  try {
    const account = await h.bobOnTwoDevices();
    const { publisher, published } = recordingPublisher();
    const drainWith = (auth: AuthServerPort) => {
      const registry = new OutboxConsumerRegistry();
      registerChangedAuthUserConsumer(registry, auth, {
        revocationPublisher: publisher,
      });
      return drainOutbox({
        db: h.db,
        clock: h.adapters.clock,
        createId: h.adapters.createId,
        registry,
      });
    };

    await h.db.transaction((tx) =>
      recordChangedAuthUser(tx, h.adapters, EXTERNAL_USER)
    );
    await drainWith(authServerListing([GOOGLE]));
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({
      topic: AUTH_REVOCATION_TOPIC(account),
      data: {
        type: AUTH_REVOCATION_EVENT_TYPE,
        accountId: account,
        reason: 'identity_unlinked',
      },
    });

    await h.db.transaction((tx) =>
      recordChangedAuthUser(tx, h.adapters, EXTERNAL_USER)
    );
    await drainWith(authServerListing([]));
    expect(published).toHaveLength(2);
    expect(published[1]).toMatchObject({
      topic: AUTH_REVOCATION_TOPIC(account),
      data: {
        type: AUTH_REVOCATION_EVENT_TYPE,
        accountId: account,
        reason: 'session_revoked',
      },
    });
  } finally {
    await h.db.disconnect();
  }
});

test('switching accounts on /identity/refresh revokes the left account', async () => {
  const { publisher, published } = recordingPublisher();
  const { db, app } = await openSeededRouteApp({
    seed: 12,
    startMs: 70_000,
    publisher,
  });
  try {
    await db.run(sql`INSERT INTO auth_users (id) VALUES (${OTHER_ACCOUNT_ID})`);
    await db.run(
      sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
          VALUES (${'idp:ext-other-user'}, ${OTHER_ACCOUNT_ID}, ${'idp'}, ${'ext-other-user'})`
    );

    const first = await app.request('http://api.test/api/identity/refresh', {
      method: 'POST',
      headers: { [ANON_ID_HEADER]: DEVICE_ID, Authorization: 'Bearer tok' },
      body: '{}',
    });
    expect(first.status).toBe(200);

    const second = await app.request('http://api.test/api/identity/refresh', {
      method: 'POST',
      headers: {
        [ANON_ID_HEADER]: DEVICE_ID,
        Authorization: 'Bearer tok-other',
      },
      body: '{}',
    });
    expect(second.status).toBe(200);
    expect(published).toEqual([
      {
        topic: AUTH_REVOCATION_TOPIC(ACCOUNT_ID),
        data: {
          type: AUTH_REVOCATION_EVENT_TYPE,
          accountId: ACCOUNT_ID,
          reason: 'signed_out',
          issuedAtMs: 70_000,
        },
      },
    ]);
  } finally {
    await db.disconnect();
  }
});

test('LinkedIdentityMirror retires a conflicting identity row and invalidates its owner bearer cache', async () => {
  const { db, ports } = await openSeededRouteApp({
    seed: 13,
    startMs: 80_000,
  });
  try {
    await db.run(sql`INSERT INTO auth_users (id) VALUES (${OTHER_ACCOUNT_ID})`);
    await db.run(
      sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
          VALUES (${'idp:ext-other-user'}, ${OTHER_ACCOUNT_ID}, ${'idp'}, ${'ext-other-user'})`
    );
    await db.run(
      sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
          VALUES (${'apple:mine'}, ${ACCOUNT_ID}, ${'apple'}, ${'apple-old'})`
    );
    await db.run(
      sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
          VALUES (${'apple:elsewhere'}, ${OTHER_ACCOUNT_ID}, ${'apple'}, ${APPLE.providerUserId})`
    );

    const resolver = new BearerAuthResolver(db, SIGNED_IN, ports);
    expect(
      await resolver.buildAppAuthContext('tok-other', DEVICE_ID)
    ).toMatchObject({ 'auth/account-id': OTHER_ACCOUNT_ID });

    await db.run(
      sql`UPDATE auth_users SET deleted_at = ${'2026-01-01T00:00:00.000Z'} WHERE id = ${OTHER_ACCOUNT_ID}`
    );

    await new LinkedIdentityMirror(db, {
      now: ports.clock.now,
      createId: ports.createId,
    }).mirror(ACCOUNT_ID, [APPLE]);

    const retired = await db.query(sql<{
      external_id: string;
      deleted_at: string | null;
    }>`
      SELECT external_id, deleted_at FROM auth_external_accounts
      WHERE id = ${'apple:elsewhere'}
    `);
    expect(
      retired[0]?.external_id.startsWith(`${APPLE.providerUserId}:retired:`)
    ).toBe(true);
    expect(retired[0]?.deleted_at).not.toBeNull();
    expect(
      await resolver.buildAppAuthContext('tok-other', DEVICE_ID)
    ).toBeNull();
  } finally {
    await db.disconnect();
  }
});
