import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { AppRecovery } from '@libs/runtime-server-ts/app-recovery';
import { reconcileDeclaredPostgresSchemas } from '@libs/runtime-server-ts/reconcile-declared-schemas';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { readUtf8, writeUtf8 } from '@pkgs/object-store-root-shared-ts/helpers';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { createEmulatesPostgresSqlClient } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import { createHarnessAdapters } from '@pkgs/uuid-shared-ts/harness-adapters';

const stamp = '2026-12-01T12:00:00.000Z';
function unused(): never {
  throw new Error('no rooms participate in the recovery fixture');
}
type Observer = {
  onRead: (text: string) => Promise<void>;
  writes: number;
  failOnWrite?: number;
  modes: (string | undefined)[];
};

function observeStatements(db: SqlClient, events: Observer): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (q) => db.prepare(q),
    query: async (q) => {
      const rows = await db.query(q);
      await events.onRead(q.sql);
      return rows;
    },
    run: (q) => {
      events.writes++;
      if (events.failOnWrite === events.writes)
        throw new Error('interrupted restore');
      return db.run(q);
    },
    transaction: (fn, mode) => db.transaction(fn, mode),
  };
}

function observe(db: SqlClient, events: Observer): SqlClient {
  return {
    ...observeStatements(db, events),
    transaction: (fn, mode) => {
      events.modes.push(mode);
      return db.transaction((tx) => fn(observeStatements(tx, events)), mode);
    },
  };
}

async function fixture() {
  const dbScope = appPostgresDbScope();
  const { sqlClient: db } = createEmulatesPostgresSqlClient({
    seed: 2,
    dbScope,
  });
  const ports = createHarnessAdapters({ seed: 2, startMs: Date.parse(stamp) });
  const objectStore = new ObjectStoreImplInMemory();
  const events: Observer = {
    onRead: () => Promise.resolve(undefined),
    writes: 0,
    modes: [],
  };
  const recovery = new AppRecovery(observe(db, events), {
    objectStore,
    ...ports,
    rooms: {
      read: unused,
      hasAuthority: unused,
      setAvailability: unused,
      send: unused,
      disconnect: unused,
      sendAndDisconnect: unused,
      eraseIdentity: unused,
    },
  });
  try {
    await reconcileDeclaredPostgresSchemas({
      sqlClient: db,
      dbScope,
      logger: createNoopLogger(),
      clock: ports.clock,
      skipAdvisoryLock: true,
      skipIndexReconcile: true,
    });
    await db.run(
      sql`INSERT INTO chess_multiplayer_games (id, created_at, updated_at, revision) VALUES ('game', ${stamp}, ${stamp}, 0)`
    );
    return {
      db,
      recovery,
      objectStore,
      events,
      replaceCheckpoint: (copy: object) =>
        writeUtf8(
          objectStore,
          'recovery/checkpoint.json',
          JSON.stringify(copy)
        ),
      [Symbol.asyncDispose]: () => db.disconnect(),
    };
  } catch (error) {
    await db.disconnect();
    throw error;
  }
}

function commands(db: SqlClient, count: number) {
  const indices = Array.from({ length: count }, (_, i) => i);
  return db.run(
    sql`INSERT INTO chess_multiplayer_commands (id,created_at,updated_at,game_id,owner_id,kind,request_id) VALUES ${bulk(
      indices.map((i) => [
        `cmd-${i}`,
        stamp,
        stamp,
        'game',
        'alice',
        'move',
        `request-${i}`,
      ])
    )}`
  );
}

async function copy(store: ObjectStoreImplInMemory) {
  const text = await readUtf8(store, 'recovery/checkpoint.json');
  if (text === null) throw new Error('missing checkpoint');
  const value: unknown = JSON.parse(text);
  if (
    typeof value !== 'object' ||
    value === null ||
    !('$integrity' in value) ||
    !('chess_multiplayer_commands' in value) ||
    !Array.isArray(value.chess_multiplayer_commands)
  )
    throw new Error('invalid checkpoint');
  return {
    ...value,
    chess_multiplayer_commands: value.chess_multiplayer_commands,
  };
}

test('a move committed during a backup cannot separate the revision from its command', async () => {
  await using f = await fixture();
  const scanned = Promise.withResolvers<undefined>();
  const resume = Promise.withResolvers<undefined>();
  f.events.onRead = async (query) => {
    if (!query.includes('chess_multiplayer_commands')) return;
    scanned.resolve(undefined);
    await resume.promise;
  };
  const save = f.recovery.save('checkpoint');
  await scanned.promise;
  const move = f.db.transaction(async (tx) => {
    await commands(tx, 1);
    await tx.run(
      sql`UPDATE chess_multiplayer_games SET revision = 1 WHERE id = 'game'`
    );
  });
  resume.resolve(undefined);
  await Promise.all([save, move]);
  expect(await copy(f.objectStore)).toMatchObject({
    chess_multiplayer_commands: [],
    chess_multiplayer_games: [{ revision: 0 }],
  });
  expect(f.events.modes).toEqual(['read-only-snapshot']);
  await f.recovery.save('checkpoint');
  expect(await copy(f.objectStore)).toMatchObject({
    chess_multiplayer_commands: [{ id: 'cmd-0' }],
    chess_multiplayer_games: [{ revision: 1 }],
  });
});

test('missing tables and duplicate commands reject the restore before writing any rows', async () => {
  await using f = await fixture();
  await commands(f.db, 1);
  await f.recovery.save('checkpoint');
  const snapshot = await copy(f.objectStore);
  const commandsInCopy = snapshot.chess_multiplayer_commands;
  for (const bad of [
    { ...snapshot, chess_multiplayer_games: undefined },
    { ...snapshot, profile_deletion_receipts: [] },
    { ...snapshot, chess_multiplayer_commands: [{ id: '' }] },
    {
      ...snapshot,
      chess_multiplayer_commands: [...commandsInCopy, { id: 'incomplete' }],
    },
    {
      ...snapshot,
      chess_multiplayer_commands: [...commandsInCopy, ...commandsInCopy],
    },
  ]) {
    await f.replaceCheckpoint(bad);
    await expect(f.recovery.recover('checkpoint')).rejects.toThrow('malformed');
    expect(f.events.writes).toBe(0);
  }
});

test('restoring a long command log is idempotent and writes bounded batches', async () => {
  await using f = await fixture();
  await commands(f.db, 513);
  await f.recovery.save('checkpoint');
  await f.db.run(sql`DELETE FROM chess_multiplayer_commands`);
  for (let attempt = 0; attempt < 2; attempt++) {
    f.events.writes = 0;
    await f.recovery.recover('checkpoint');
    const rows = await f.db.query(
      sql<{
        id: string;
        request_id: string;
      }>`SELECT id, request_id FROM chess_multiplayer_commands ORDER BY id`
    );
    expect(rows).toHaveLength(513);
    expect(rows).toContainEqual({ id: 'cmd-512', request_id: 'request-512' });
    expect(f.events.writes).toBeLessThanOrEqual(6);
  }
});

test('a fault in the second command batch rolls back the first and permits a complete retry', async () => {
  await using f = await fixture();
  await commands(f.db, 129);
  await f.recovery.save('checkpoint');
  await f.db.run(sql`DELETE FROM chess_multiplayer_commands`);
  f.events.failOnWrite = 2;
  await expect(f.recovery.recover('checkpoint')).rejects.toThrow(
    'interrupted restore'
  );
  expect(
    await f.db.query(
      sql<{ id: string }>`SELECT id FROM chess_multiplayer_commands`
    )
  ).toEqual([]);
  delete f.events.failOnWrite;
  await f.recovery.recover('checkpoint');
  expect(
    await f.db.query(
      sql<{ id: string }>`SELECT id FROM chess_multiplayer_commands`
    )
  ).toHaveLength(129);
});

test('an entire table with the same missing or undeclared field fails before restoration', async () => {
  await using f = await fixture();
  await commands(f.db, 2);
  await f.recovery.save('checkpoint');
  const snapshot = await copy(f.objectStore);
  for (const field of ['created_at', 'request_id', 'unexpected']) {
    const rows = snapshot.chess_multiplayer_commands.map((row) => {
      if (typeof row !== 'object' || row === null)
        throw new Error('Expected command row');
      if (field === 'unexpected') return { ...row, unexpected: 'injected' };
      return Object.fromEntries(
        Object.entries(row).filter(([name]) => name !== field)
      );
    });
    await f.replaceCheckpoint({
      ...snapshot,
      chess_multiplayer_commands: rows,
    });
    await expect(f.recovery.recover('checkpoint')).rejects.toThrow('malformed');
    expect(f.events.writes).toBe(0);
  }
});

test('a drifted source cannot replace a known good recovery copy', async () => {
  await using f = await fixture();
  await commands(f.db, 1);
  await f.recovery.save('checkpoint');
  const before = await readUtf8(f.objectStore, 'recovery/checkpoint.json');
  await f.db.run(
    sql`ALTER TABLE chess_multiplayer_commands ADD COLUMN undecided text`
  );
  await expect(f.recovery.save('checkpoint')).rejects.toThrow(
    'declared schema'
  );
  expect(await readUtf8(f.objectStore, 'recovery/checkpoint.json')).toBe(
    before
  );
});

test('a lost command, changed ID or altered move fails integrity before a restore starts', async () => {
  await using f = await fixture();
  await commands(f.db, 2);
  await f.recovery.save('checkpoint');
  const original = await readUtf8(f.objectStore, 'recovery/checkpoint.json');
  if (original === null) throw new Error('missing checkpoint');
  await f.db.run(sql`DELETE FROM chess_multiplayer_commands`);
  const snapshot = await copy(f.objectStore);
  const [first, second] = snapshot.chess_multiplayer_commands;
  if (typeof first !== 'object' || first === null)
    throw new Error('expected command');
  for (const rows of [
    [second],
    [{ ...first, id: 'changed' }, second],
    [{ ...first, kind: 'resign' }, second],
    [{ ...first, owner_id: 'other' }, second],
    [{ ...first, updated_at: '2026-12-02T12:00:00.000Z' }, second],
  ]) {
    await f.replaceCheckpoint({
      ...snapshot,
      chess_multiplayer_commands: rows,
    });
    await expect(f.recovery.recover('checkpoint')).rejects.toThrow('integrity');
    expect(f.events.modes).toEqual(['read-only-snapshot']);
    expect(f.events.writes).toBe(0);
  }
  await writeUtf8(f.objectStore, 'recovery/checkpoint.json', original);
  await f.recovery.recover('checkpoint');
  expect(
    await f.db.query(
      sql<{
        id: string;
        kind: string;
      }>`SELECT id, kind FROM chess_multiplayer_commands ORDER BY id`
    )
  ).toEqual([
    { id: 'cmd-0', kind: 'move' },
    { id: 'cmd-1', kind: 'move' },
  ]);
});

test('a pinned digest detects a previously valid snapshot substituted at the same key', async () => {
  await using f = await fixture();
  const oldReceipt = await f.recovery.save('checkpoint');
  const previous = await copy(f.objectStore);
  await commands(f.db, 1);
  const currentReceipt = await f.recovery.save('checkpoint');
  const current = await copy(f.objectStore);
  await f.db.run(sql`DELETE FROM chess_multiplayer_commands`);
  await f.replaceCheckpoint(previous);
  await expect(
    f.recovery.recover('checkpoint', currentReceipt)
  ).rejects.toThrow('integrity');
  expect(oldReceipt).not.toBe(currentReceipt);
  expect(f.events.writes).toBe(0);
  await f.replaceCheckpoint(current);
  await f.recovery.recover('checkpoint', currentReceipt);
  expect(
    await f.db.query(
      sql<{ id: string }>`SELECT id FROM chess_multiplayer_commands`
    )
  ).toEqual([{ id: 'cmd-0' }]);
});

test('corrupt metadata and a saved copy placed under the wrong key fail closed', async () => {
  await using f = await fixture();
  await f.recovery.save('checkpoint');
  const saved = await copy(f.objectStore);
  await writeUtf8(f.objectStore, 'recovery/other.json', JSON.stringify(saved));
  await expect(f.recovery.recover('other')).rejects.toThrow('integrity');
  for (const metadata of [
    null,
    {},
    { version: 1, sha256: '0'.repeat(64) },
    { version: 2, sha256: '0'.repeat(64) },
  ]) {
    await f.replaceCheckpoint({ ...saved, $integrity: metadata });
    await expect(f.recovery.recover('checkpoint')).rejects.toThrow('integrity');
  }
  expect(f.events.modes).toEqual(['read-only-snapshot']);
  expect(f.events.writes).toBe(0);
});

test('legacy copies require a separately trusted digest and retain schema checks', async () => {
  await using f = await fixture();
  await commands(f.db, 1);
  await f.recovery.save('checkpoint');
  const { $integrity, ...legacy } = await copy(f.objectStore);
  expect($integrity).toMatchObject({ version: 1 });
  const original = JSON.stringify(legacy);
  const trusted = createHash('sha256').update(original).digest('hex');
  await f.db.run(sql`DELETE FROM chess_multiplayer_commands`);
  await writeUtf8(f.objectStore, 'recovery/checkpoint.json', original);
  await expect(f.recovery.recover('checkpoint')).rejects.toThrow(
    'Legacy recovery'
  );
  await f.replaceCheckpoint({ ...legacy, chess_multiplayer_commands: [] });
  await expect(f.recovery.recoverLegacy('checkpoint', trusted)).rejects.toThrow(
    'integrity'
  );
  const injected = JSON.stringify({ ...legacy, profile_deletion_receipts: [] });
  await writeUtf8(f.objectStore, 'recovery/checkpoint.json', injected);
  await expect(
    f.recovery.recoverLegacy(
      'checkpoint',
      createHash('sha256').update(injected).digest('hex')
    )
  ).rejects.toThrow('malformed');
  expect(f.events.modes).toEqual(['read-only-snapshot']);
  expect(f.events.writes).toBe(0);
  await writeUtf8(f.objectStore, 'recovery/checkpoint.json', original);
  await f.recovery.recoverLegacy('checkpoint', trusted);
  expect(
    await f.db.query(
      sql<{ id: string }>`SELECT id FROM chess_multiplayer_commands`
    )
  ).toEqual([{ id: 'cmd-0' }]);
});

test('restoring a verified copy leaves newer protected journal entries intact', async () => {
  await using f = await fixture();
  await f.db.run(
    sql`INSERT INTO billing_payment_evidence (id, created_at, updated_at, refunded_minor) VALUES ('order', ${stamp}, ${stamp}, 0)`
  );
  const receipt = await f.recovery.save('checkpoint');
  const saved = await copy(f.objectStore);
  for (const table of [
    'profile_account_privacy',
    'profile_deletion_receipts',
    'profile_legal_preservations',
    'billing_payment_evidence',
    'billing_account_closures',
  ]) {
    expect(Object.hasOwn(saved, table)).toBe(false);
  }
  await f.db.run(
    sql`UPDATE billing_payment_evidence SET refunded_minor = 400 WHERE id = 'order'`
  );
  await f.db.run(
    sql`UPDATE chess_multiplayer_games SET revision = 6 WHERE id = 'game'`
  );
  await f.recovery.recover('checkpoint', receipt);
  expect(
    await f.db.query(
      sql<{
        refunded_minor: number;
      }>`SELECT refunded_minor FROM billing_payment_evidence WHERE id = 'order'`
    )
  ).toEqual([{ refunded_minor: 400 }]);
  expect(
    await f.db.query(
      sql<{
        revision: number;
      }>`SELECT revision FROM chess_multiplayer_games WHERE id = 'game'`
    )
  ).toEqual([{ revision: 0 }]);
});

test('reconciled tables with retired physical columns save only their current fields and recover with the pinned receipt', async () => {
  await using f = await fixture();
  await f.db.run(
    sql`INSERT INTO client_config (id,created_at,updated_at,value) VALUES ('setting',${stamp},${stamp},${'true'})`
  );
  await f.db.run(
    sql`INSERT INTO chess_puzzles (id,created_at,updated_at,rating) VALUES ('exercise',${stamp},${stamp},1234)`
  );
  const receipt = await f.recovery.save('checkpoint');
  const saved = await copy(f.objectStore);
  expect(saved).toMatchObject({
    client_config: [{ id: 'setting' }],
    chess_puzzles: [{ id: 'exercise', rating: 1234 }],
  });
  for (const retired of ['enabled', 'google_web_client_id', 'sync_pool']) {
    expect(JSON.stringify(saved).includes('"' + retired + '":')).toBe(false);
  }
  await f.db.run(sql`DELETE FROM client_config`);
  await f.db.run(sql`DELETE FROM chess_puzzles`);
  await f.recovery.recover('checkpoint', receipt);
  expect(
    await f.db.query(sql<{ id: string }>`SELECT id FROM client_config`)
  ).toEqual([{ id: 'setting' }]);
  expect(
    await f.db.query(sql<{ rating: number }>`SELECT rating FROM chess_puzzles`)
  ).toEqual([{ rating: 1234 }]);
});

test('trusted legacy snapshots may contain the complete retired schema but cannot repopulate it', async () => {
  await using f = await fixture();
  await f.recovery.save('checkpoint');
  const { $integrity, ...legacy } = await copy(f.objectStore);
  expect($integrity).toMatchObject({ version: 1 });
  const current = {
    id: 'setting',
    created_at: stamp,
    updated_at: stamp,
    deleted_at: null,
    value: 'true',
  };
  const restored = async (row: object) => {
    const text = JSON.stringify({ ...legacy, client_config: [row] });
    const digest = createHash('sha256').update(text).digest('hex');
    await writeUtf8(f.objectStore, 'recovery/checkpoint.json', text);
    await f.recovery.recoverLegacy('checkpoint', digest);
  };
  await expect(restored({ ...current, enabled: true })).rejects.toThrow(
    'malformed'
  );
  await expect(
    restored({
      ...current,
      enabled: true,
      google_web_client_id: null,
      unknown: 0,
    })
  ).rejects.toThrow('malformed');
  expect(f.events.writes).toBe(0);
  await restored({
    ...current,
    enabled: true,
    google_web_client_id: 'retired',
  });
  const rows = await f.db.query(
    sql<Record<string, unknown>>`SELECT * FROM client_config`
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]?.['enabled']).toBeNull();
  expect(rows[0]?.['google_web_client_id']).toBeNull();
});
