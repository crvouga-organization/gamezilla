import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import {
  defineOutboxPassOn,
  OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AUTH_SERVER } from '@product/auth-server/sub-server';
import { EnsureInternalAccountUseCase } from '@product/auth-shared/ensure-internal-account-use-case';
import { ExternalAccountRepository } from '@product/auth-shared/external-account-repository';
import { AUTH_TABLES } from '@product/auth-shared/tables';

const adapters = createHarnessAdapters({ seed: 1 });

const EXTERNAL_USER_ID = 'user_external_2';
const PRIMARY_AUTH_PROVIDER = 'idp';

function makeFakeAuthServer(): AuthServerPort {
  return {
    provider: PRIMARY_AUTH_PROVIDER,
    deleteUser: () =>
      Promise.reject(new Error('deleteUser is outside this fixture')),
    verifySessionToken: async () => null,
    getUser: async () => null,
  };
}

async function migrateAuthTables(db: SqlClient): Promise<void> {
  await reconcileSqliteSchema(
    db,
    registerTables([...AUTH_TABLES, ...OUTBOX_TABLES])
  );
}

async function openAuthDb(): Promise<SqlClient> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await migrateAuthTables(db);
  return db;
}

function provisioningFor(
  db: SqlClient,
  authServer: AuthServerPort = makeFakeAuthServer()
) {
  return new EnsureInternalAccountUseCase(db, adapters, authServer);
}

function provisionExternalUser(
  db: SqlClient,
  authServer: AuthServerPort = makeFakeAuthServer()
) {
  return provisioningFor(db, authServer).execute({
    externalUserId: EXTERNAL_USER_ID,
  });
}

async function linkExternalUser(db: SqlClient, userId: string): Promise<void> {
  const now = new Date(adapters.clock.now()).toISOString();
  await db.run(sql<void>`
    INSERT INTO auth_users (id, created_at)
    VALUES (${userId}, ${now})
  `);
  await db.run(sql<void>`
    INSERT INTO auth_external_accounts (
      id,
      user_id,
      provider,
      external_id,
      metadata,
      created_at
    )
    VALUES (
      ${`${PRIMARY_AUTH_PROVIDER}:${EXTERNAL_USER_ID}`},
      ${userId},
      ${PRIMARY_AUTH_PROVIDER},
      ${EXTERNAL_USER_ID},
      ${'{}'},
      ${now}
    )
  `);
}

describe('AccountProvisioningService', () => {
  let sqlClient: SqlClient;

  beforeEach(async () => {
    sqlClient = await openAuthDb();
  });

  afterEach(async () => {
    await sqlClient.disconnect();
  });

  test('returns existing user id for known external user', async () => {
    const userId = '33333333-3333-4333-8333-333333333333';
    await linkExternalUser(sqlClient, userId);

    expect(await provisionExternalUser(sqlClient)).toBe(userId);
  });

  test('adopts existing link when a candidate insert loses the race', async () => {
    const winnerId = '33333333-3333-4333-8333-333333333333';
    await linkExternalUser(sqlClient, winnerId);

    expect(await provisionExternalUser(sqlClient)).toBe(winnerId);
  });
});

describe('AccountProvisioningService telemetry', () => {
  let sqlClient: SqlClient;

  beforeEach(async () => {
    sqlClient = await openAuthDb();
  });

  afterEach(async () => {
    await sqlClient.disconnect();
  });

  // regression: provisioning-telemetry-stale-context
  test('creates user, external account and durable telemetry with the outbox context', async () => {
    const externalAccounts = new ExternalAccountRepository(sqlClient);
    const resolved = await provisionExternalUser(sqlClient);

    expect(
      await externalAccounts.findUserIdByPrimaryAuthExternalId(
        PRIMARY_AUTH_PROVIDER,
        EXTERNAL_USER_ID
      )
    ).toBe(resolved);
    expect(
      await externalAccounts.readExternalAccountId(
        resolved,
        PRIMARY_AUTH_PROVIDER
      )
    ).toBe(EXTERNAL_USER_ID);
    const events = await sqlClient.query(
      sql<{ payload: string }>`SELECT payload FROM outbox_events`
    );
    expect(events).toHaveLength(1);
    const payload = JSON.parse(present(events[0], 'events[0]').payload);
    expect(payload).toMatchObject({
      attributes: { 'subject.id': expect.stringMatching(/^[a-f0-9]{64}$/) },
    });
    expect(present(events[0], 'events[0]').payload).not.toContain(resolved);
  });

  test('a new account reaches a listener on the events the auth server announces, once', async () => {
    const heard: string[] = [];
    const registry = new OutboxConsumerRegistry();
    for (const { contract, outbox } of present(
      AUTH_SERVER.telemetryEvents,
      'auth events'
    ))
      registry.register(
        defineOutboxPassOn({
          id: `heard:${contract.name}`,
          delivery: 'background',
          on: outbox.message,
          passOn: async () => {
            heard.push(contract.name);
          },
        })
      );
    await syncOutboxSubscriptions(sqlClient, { ...adapters, registry });
    await provisionExternalUser(sqlClient);
    await provisionExternalUser(sqlClient);
    await drainOutbox({ db: sqlClient, ...adapters, registry });

    expect(heard).toEqual(['identity.account.provisioned']);
  });
});

describe('AccountProvisioningService repeated ensures', () => {
  let sqlClient: SqlClient;

  beforeEach(async () => {
    sqlClient = await openAuthDb();
  });

  afterEach(async () => {
    await sqlClient.disconnect();
  });

  test('repeated ensures resolve to the same account id and single link', async () => {
    const authServer = makeFakeAuthServer();
    const provisioning = provisioningFor(sqlClient, authServer);
    const a = await provisioning.execute({
      externalUserId: EXTERNAL_USER_ID,
    });
    const b = await provisioning.execute({
      externalUserId: EXTERNAL_USER_ID,
    });

    expect(a).toBe(b);
    expect(
      await new ExternalAccountRepository(
        sqlClient
      ).findUserIdByPrimaryAuthExternalId(
        PRIMARY_AUTH_PROVIDER,
        EXTERNAL_USER_ID
      )
    ).toBe(a);

    const linkRows = await sqlClient.query(sql<{ user_id: string }>`
      SELECT user_id
      FROM auth_external_accounts
      WHERE provider = ${PRIMARY_AUTH_PROVIDER}
        AND external_id = ${EXTERNAL_USER_ID}
    `);
    expect(linkRows).toHaveLength(1);
    expect(linkRows[0]?.user_id).toBe(a);
  });
});

describe('AccountProvisioningService synthetic accounts', () => {
  let sqlClient: SqlClient;

  beforeEach(async () => {
    sqlClient = await openAuthDb();
  });

  afterEach(async () => {
    await sqlClient.disconnect();
  });

  async function syntheticAt(userId: string): Promise<string | null> {
    const rows = await sqlClient.query(sql<{ synthetic_at: string | null }>`
      SELECT synthetic_at FROM auth_users WHERE id = ${userId}
    `);
    return present(rows[0], 'rows[0]').synthetic_at;
  }

  // regression: synthetic-monitor-account-not-marked-synthetic
  test('a synthetic sign-in provisions an account marked synthetic', async () => {
    const accountId = await provisioningFor(sqlClient).execute({
      externalUserId: EXTERNAL_USER_ID,
      synthetic: true,
    });

    expect(await syntheticAt(accountId)).not.toBeNull();
  });

  test('a person signing in provisions an account that is not synthetic', async () => {
    const accountId = await provisionExternalUser(sqlClient);

    expect(await syntheticAt(accountId)).toBeNull();
  });
});

const GUEST_ID = '44444444-4444-4444-8444-444444444444';

async function linkGuestElsewhere(tx: SqlClient): Promise<void> {
  await tx.run(
    sql<void>`UPDATE auth_users SET is_anon = ${false} WHERE id = ${GUEST_ID}`
  );
  await new ExternalAccountRepository(tx).insertExternalAccountIfAbsent({
    userId: GUEST_ID,
    provider: PRIMARY_AUTH_PROVIDER,
    externalId: EXTERNAL_USER_ID,
    now: adapters.clock.now,
    createId: adapters.createId,
  });
}

function writeOf(text: string): string | null {
  const write = /^\s*(INSERT|UPDATE)\s+(INTO\s+)?(\w+)/i.exec(text);
  return write === null ? null : `${write[1]?.toUpperCase()} ${write[3]}`;
}

function racedByAnotherRequest(db: SqlClient) {
  const writes: string[] = [];
  const modes: (string | undefined)[] = [];
  let raced = false;
  const beforeWrite = async (tx: SqlClient, text: string) => {
    const write = writeOf(text);
    if (write === null) return;
    writes.push(write);
    if (raced) return;
    raced = true;
    await linkGuestElsewhere(tx);
  };
  const client: SqlClient = {
    ...db,
    transaction: (fn, mode) => {
      modes.push(mode);
      return db.transaction(
        (tx) =>
          fn({
            ...tx,
            query: async (query) => {
              await beforeWrite(tx, query.sql);
              return tx.query(query);
            },
            run: async (query) => {
              await beforeWrite(tx, query.sql);
              return tx.run(query);
            },
          }),
        mode
      );
    },
  };
  return { client, writes, modes };
}

async function openWithGuest(): Promise<SqlClient> {
  const db = await openAuthDb();
  const now = new Date(adapters.clock.now()).toISOString();
  await db.run(sql<void>`
    INSERT INTO auth_users (id, created_at, is_anon)
    VALUES (${GUEST_ID}, ${now}, ${true})
  `);
  return db;
}

describe('AccountProvisioningService guest upgrades racing each other', () => {
  let sqlClient: SqlClient;

  beforeEach(async () => {
    sqlClient = await openWithGuest();
  });

  afterEach(async () => {
    await sqlClient.disconnect();
  });

  // regression: concurrent-guest-upgrades-conflict-on-the-guest-row
  test('a request that loses the upgrade to a concurrent one adopts the winner without writing the guest row', async () => {
    const { client, writes, modes } = racedByAnotherRequest(sqlClient);

    const accountId = await provisioningFor(client).execute({
      externalUserId: EXTERNAL_USER_ID,
      upgradeUserId: GUEST_ID,
    });

    expect(accountId).toBe(GUEST_ID);
    expect(modes).toEqual(['read-committed']);
    expect(writes).toEqual(['INSERT auth_external_accounts']);
    expect(
      await sqlClient.query(sql<{ id: string }>`SELECT id FROM outbox_events`)
    ).toHaveLength(0);
  });

  test('the request that wins the upgrade links the guest, clears the guest flag and announces it once', async () => {
    const accountId = await provisioningFor(sqlClient).execute({
      externalUserId: EXTERNAL_USER_ID,
      upgradeUserId: GUEST_ID,
    });

    expect(accountId).toBe(GUEST_ID);
    const rows = await sqlClient.query(
      sql<{
        is_anon: unknown;
      }>`SELECT is_anon FROM auth_users WHERE id = ${GUEST_ID}`
    );
    expect(Boolean(present(rows[0], 'rows[0]').is_anon)).toBe(false);
    expect(
      await sqlClient.query(sql<{ id: string }>`SELECT id FROM outbox_events`)
    ).toHaveLength(1);
  });
});
