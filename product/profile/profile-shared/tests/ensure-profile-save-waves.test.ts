import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { wrapMutationDbWithFallback } from '@platform/sync-engine-shared/write-capture';
import {
  createAppModeration,
  SHIPPED_TEAM_RULES,
} from '@product/moderation-shared/policy';
import { claimUsernameMutation } from '@product/profile-shared/claim-username-mutation';
import { ensureProfileMutation } from '@product/profile-shared/ensure-profile-mutation';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const MODERATION = createAppModeration(SHIPPED_TEAM_RULES);

async function yieldMicrotasks(steps: number): Promise<void> {
  for (let i = 0; i < steps; i += 1) {
    await Promise.resolve();
  }
}

function waveTrackingTx(db: SqlTx) {
  let inFlight = 0;
  let waves = 0;
  const statements: string[] = [];
  const track = async <T>(text: string, work: () => Promise<T>): Promise<T> => {
    statements.push(text.replace(/\s+/g, ' ').trim());
    if (inFlight === 0) waves += 1;
    inFlight += 1;
    await yieldMicrotasks(2);
    try {
      return await work();
    } finally {
      inFlight -= 1;
    }
  };
  const tx: SqlTx = {
    query: (q) => track(q.sql, () => db.query(q)),
    run: (q) => track(q.sql, () => db.run(q)),
  };
  return { tx, statements, waveCount: () => waves };
}

test('ensureProfile creates a new profile in 2 waves and skips auth_users lookup when no username is passed', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(PROFILE_TABLES));
    const env = {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'dev-1',
      isAnon: false,
      now: () => new Date('2026-12-18T00:00:00.000Z'),
      serverNow: () => new Date('2026-12-18T00:00:00.000Z'),
      createId: () => 'id-1',
      contentRules: MODERATION,
    };

    const first = waveTrackingTx(db);
    let astLoaded = false;
    const wrappedFirst = wrapMutationDbWithFallback(first.tx, env, () => {
      astLoaded = true;
      return Promise.reject(new Error('unexpected AST fallback'));
    });
    await ensureProfileMutation.run({ tx: wrappedFirst.tx, env }, {});

    expect(first.waveCount()).toBe(2);
    expect(astLoaded).toBe(false);
    expect(first.statements.some((s) => s.includes('auth_users'))).toBe(false);

    const second = waveTrackingTx(db);
    const wrappedSecond = wrapMutationDbWithFallback(second.tx, env, () => {
      astLoaded = true;
      return Promise.reject(new Error('unexpected AST fallback'));
    });
    await ensureProfileMutation.run({ tx: wrappedSecond.tx, env }, {});

    expect(second.waveCount()).toBe(1);
    expect(astLoaded).toBe(false);

    const [row] = await db.query(
      sql<{
        id: string;
        avatar_config: string | null;
        username: string;
        username_norm: string;
      }>`SELECT id, username, username_norm, avatar_config FROM profile WHERE id = ${'alice'}`
    );
    expect(row?.id).toBe('alice');
    expect(row?.avatar_config).toBeNull();
    expect(row?.username.length).toBeGreaterThan(0);
    expect(row?.username_norm).toBe(row?.username.toLowerCase());
  } finally {
    await db.disconnect();
  }
});

test('ensureProfile applies a preferred username on creation in 2 waves', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(PROFILE_TABLES));
    await db.run(
      sql`CREATE TABLE auth_users (id TEXT PRIMARY KEY, is_anon INTEGER)`
    );
    await db.run(
      sql`INSERT INTO auth_users (id, is_anon) VALUES (${'bob'}, ${0})`
    );
    const env = {
      actorId: 'bob',
      accountId: 'bob',
      deviceId: 'dev-2',
      isAnon: false,
      now: () => new Date('2026-12-18T00:00:00.000Z'),
      serverNow: () => new Date('2026-12-18T00:00:00.000Z'),
      createId: () => 'id-2',
      contentRules: MODERATION,
    };

    const tracked = waveTrackingTx(db);
    const wrapped = wrapMutationDbWithFallback(tracked.tx, env, () =>
      Promise.reject(new Error('unexpected AST fallback'))
    );
    await ensureProfileMutation.run(
      { tx: wrapped.tx, env },
      { username: 'BobPlayer' }
    );

    expect(tracked.waveCount()).toBe(2);
    const [row] = await db.query(
      sql<{
        username: string;
        username_norm: string;
      }>`SELECT username, username_norm FROM profile WHERE id = ${'bob'}`
    );
    expect(row).toEqual({
      username: 'bobplayer',
      username_norm: 'bobplayer',
    });
  } finally {
    await db.disconnect();
  }
});

test('claimUsername completes in at most 2 waves for both existing and new profiles without AST fallback', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(PROFILE_TABLES));
    const aliceEnv = {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'dev-1',
      isAnon: false,
      now: () => new Date('2026-12-18T00:00:00.000Z'),
      createId: () => 'id-1',
      contentRules: MODERATION,
    };

    const first = waveTrackingTx(db);
    let firstAst = false;
    const wrappedFirst = wrapMutationDbWithFallback(first.tx, aliceEnv, () => {
      firstAst = true;
      return Promise.reject(new Error('unexpected AST fallback'));
    });
    await claimUsernameMutation.run(
      { tx: wrappedFirst.tx, env: aliceEnv },
      { username: 'AliceFirst' }
    );
    expect(first.waveCount()).toBeLessThanOrEqual(2);
    expect(firstAst).toBe(false);
    const [created] = await db.query(
      sql<{
        avatar_config: string | null;
      }>`SELECT avatar_config FROM profile WHERE id = ${'alice'}`
    );
    expect(created?.avatar_config).toBeNull();

    const laterEnv = {
      ...aliceEnv,
      now: () => new Date('2027-02-01T00:00:00.000Z'),
    };
    const second = waveTrackingTx(db);
    let secondAst = false;
    const wrappedSecond = wrapMutationDbWithFallback(
      second.tx,
      laterEnv,
      () => {
        secondAst = true;
        return Promise.reject(new Error('unexpected AST fallback'));
      }
    );
    await claimUsernameMutation.run(
      { tx: wrappedSecond.tx, env: laterEnv },
      { username: 'AliceNext' }
    );
    expect(second.waveCount()).toBeLessThanOrEqual(2);
    expect(secondAst).toBe(false);

    const [row] = await db.query(
      sql<{
        username: string;
        username_norm: string;
      }>`SELECT username, username_norm FROM profile WHERE id = ${'alice'}`
    );
    expect(row).toEqual({
      username: 'alicenext',
      username_norm: 'alicenext',
    });
  } finally {
    await db.disconnect();
  }
});
