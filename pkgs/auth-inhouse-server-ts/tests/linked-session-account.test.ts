import { expect, test } from 'bun:test';
import { createAuthServerAdapter } from '@pkgs/auth-inhouse-server-ts/create-auth-server-adapter';
import { IdpRepository } from '@pkgs/auth-inhouse-server-ts/idp-repository';
import { reconcileIdpSqlite } from '@pkgs/auth-inhouse-server-ts/reconcile-idp-sqlite';
import { AUTH_SESSION_TTL_MS } from '@pkgs/auth-inhouse-shared-ts/auth-constants';
import { IDP_PROVIDER_LABEL } from '@pkgs/auth-inhouse-shared-ts/provider-label';
import type { LinkedSessionAccount } from '@pkgs/auth-root-shared-ts/verified-session';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { createHarnessIds } from '@pkgs/uuid-shared-ts/seeded-create-id';

const SECRET = 'linked-session-account-test-secret';

function countingQueries(db: SqlClient) {
  let statements = 0;
  const client = new Proxy(db, {
    get(target, property, receiver) {
      if (property !== 'query') {
        const value: unknown = Reflect.get(target, property, receiver);
        return value;
      }
      return async (statement: Parameters<SqlClient['query']>[0]) => {
        statements += 1;
        return await target.query(statement);
      };
    },
  });
  return { client, statements: () => statements };
}

async function openLinkedDb() {
  const db = SqlClientImplEmulatesSqlite.open({ seed: 1 });
  await reconcileIdpSqlite(db);
  await db.run(sql`
    CREATE TABLE auth_users (
      id TEXT PRIMARY KEY,
      deleted_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE auth_external_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      external_id TEXT NOT NULL
    )
  `);
  await db.run(sql`
    CREATE TABLE population_users (
      id TEXT PRIMARY KEY,
      email TEXT
    )
  `);
  const { clock } = createHarnessClock();
  const { createId } = createHarnessIds(1);
  const repo = new IdpRepository(db, clock, createId, SECRET);
  return { db, clock, createId, repo };
}

async function verifyLinked(args: {
  readonly db: SqlClient;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly token: string;
  readonly linkAppAccount: boolean;
}) {
  const counted = countingQueries(args.db);
  const session = await createAuthServerAdapter({
    getSql: () => counted.client,
    clock: args.clock,
    createId: args.createId,
    secret: SECRET,
    ...(args.linkAppAccount ? { linkAppAccount: true } : {}),
  }).verifySessionToken(args.token);
  return { session, statements: counted.statements() };
}

test('a signed-in session read returns the linked account and population in one statement', async () => {
  const { db, clock, createId, repo } = await openLinkedDb();
  try {
    const userId = createId();
    const email = 'player@example.test';
    await repo.insertUser({ id: userId, email, name: null, image: null });
    const { token } = await repo.createSession(userId);
    await db.run(sql`
      INSERT INTO auth_users (id, deleted_at) VALUES (${'account'}, ${null})
    `);
    await db.run(sql`
      INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
      VALUES (${'link'}, ${'account'}, ${IDP_PROVIDER_LABEL}, ${userId})
    `);
    await db.run(sql`
      INSERT INTO population_users (id, email) VALUES (${'bot'}, ${email})
    `);

    const { session, statements } = await verifyLinked({
      db,
      clock,
      createId,
      token,
      linkAppAccount: true,
    });

    expect(session).toMatchObject({
      synthetic: false,
      externalUserId: userId,
      accountId: null,
      email,
      linkedAccount: {
        accountId: 'account',
        deleted: false,
        populationAddress: true,
      } satisfies LinkedSessionAccount,
    });
    expect(statements).toBe(1);
  } finally {
    await db.disconnect();
  }
});

test('a signed-in session read marks a deleted account without a second statement', async () => {
  const { db, clock, createId, repo } = await openLinkedDb();
  try {
    const userId = createId();
    await repo.insertUser({
      id: userId,
      email: 'player@example.test',
      name: null,
      image: null,
    });
    const { token } = await repo.createSession(userId);
    await db.run(sql`
      INSERT INTO auth_users (id, deleted_at)
      VALUES (${'account'}, ${'2026-12-18T00:00:00.000Z'})
    `);
    await db.run(sql`
      INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
      VALUES (${'link'}, ${'account'}, ${IDP_PROVIDER_LABEL}, ${userId})
    `);

    const { session, statements } = await verifyLinked({
      db,
      clock,
      createId,
      token,
      linkAppAccount: true,
    });

    expect(session?.linkedAccount).toEqual({
      accountId: 'account',
      deleted: true,
      populationAddress: false,
    });
    expect(statements).toBe(1);
  } finally {
    await db.disconnect();
  }
});

test('a monitor session does not inherit a population address from the joined read', async () => {
  const { db, clock, createId, repo } = await openLinkedDb();
  try {
    const userId = `synthetic-monitor:${createId()}`;
    const email = 'monitor@example.test';
    await repo.insertUser({ id: userId, email, name: null, image: null });
    const { token } = await repo.createSession(userId);
    await db.run(sql`
      INSERT INTO auth_users (id, deleted_at) VALUES (${'account'}, ${null})
    `);
    await db.run(sql`
      INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
      VALUES (${'link'}, ${'account'}, ${IDP_PROVIDER_LABEL}, ${userId})
    `);
    await db.run(sql`
      INSERT INTO population_users (id, email) VALUES (${'bot'}, ${email})
    `);

    const { session, statements } = await verifyLinked({
      db,
      clock,
      createId,
      token,
      linkAppAccount: true,
    });

    expect(session).toMatchObject({
      synthetic: true,
      linkedAccount: {
        accountId: 'account',
        deleted: false,
        populationAddress: false,
      },
    });
    expect(statements).toBe(1);
  } finally {
    await db.disconnect();
  }
});

test('a session with no email does not inherit a population address', async () => {
  const { db, clock, createId, repo } = await openLinkedDb();
  try {
    const userId = createId();
    await repo.insertUser({
      id: userId,
      email: null,
      name: null,
      image: null,
    });
    const { token } = await repo.createSession(userId);
    await db.run(sql`
      INSERT INTO auth_users (id, deleted_at) VALUES (${'account'}, ${null})
    `);
    await db.run(sql`
      INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
      VALUES (${'link'}, ${'account'}, ${IDP_PROVIDER_LABEL}, ${userId})
    `);
    await db.run(sql`
      INSERT INTO population_users (id, email) VALUES (${'bot'}, ${null})
    `);

    const { session, statements } = await verifyLinked({
      db,
      clock,
      createId,
      token,
      linkAppAccount: true,
    });

    expect(session?.linkedAccount).toEqual({
      accountId: 'account',
      deleted: false,
      populationAddress: false,
    });
    expect(statements).toBe(1);
  } finally {
    await db.disconnect();
  }
});

test('a session with no app account reports the miss in the same statement', async () => {
  const { db, clock, createId, repo } = await openLinkedDb();
  try {
    const userId = createId();
    await repo.insertUser({
      id: userId,
      email: 'player@example.test',
      name: null,
      image: null,
    });
    const { token } = await repo.createSession(userId);

    const { session, statements } = await verifyLinked({
      db,
      clock,
      createId,
      token,
      linkAppAccount: true,
    });

    expect(session?.linkedAccount).toBeNull();
    expect(statements).toBe(1);
  } finally {
    await db.disconnect();
  }
});

test('an expired session stays unverified after the joined read', async () => {
  const { db, clock, createId, repo } = await openLinkedDb();
  try {
    const userId = createId();
    await repo.insertUser({
      id: userId,
      email: 'player@example.test',
      name: null,
      image: null,
    });
    const { token } = await repo.createSession(userId);
    clock.advance(AUTH_SESSION_TTL_MS);

    const { session, statements } = await verifyLinked({
      db,
      clock,
      createId,
      token,
      linkAppAccount: true,
    });

    expect(session).toBeNull();
    expect(statements).toBe(1);
  } finally {
    await db.disconnect();
  }
});

test('session verification without the account link does not read app tables', async () => {
  const db = SqlClientImplEmulatesSqlite.open({ seed: 1 });
  await reconcileIdpSqlite(db);
  try {
    const { clock } = createHarnessClock();
    const { createId } = createHarnessIds(1);
    const repo = new IdpRepository(db, clock, createId, SECRET);
    const userId = createId();
    await repo.insertUser({
      id: userId,
      email: 'player@example.test',
      name: null,
      image: null,
    });
    const { token } = await repo.createSession(userId);

    const { session, statements } = await verifyLinked({
      db,
      clock,
      createId,
      token,
      linkAppAccount: false,
    });

    expect(session?.externalUserId).toBe(userId);
    expect(session?.linkedAccount).toBeUndefined();
    expect(statements).toBe(1);
  } finally {
    await db.disconnect();
  }
});
