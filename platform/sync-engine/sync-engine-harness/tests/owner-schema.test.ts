import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { transactionPrograms } from '@platform/sql-client-shared/statements';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { unsafe } from '@platform/sql-shared/sql';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import {
  getLocalSchemaTargetVersion,
  type MigrateLocalSchemaOptions,
  migrateLocalSchema,
} from '@platform/sync-engine-client/local-schema-migrate';
import {
  type MergeProgramInput,
  registerMergeProgram,
} from '@platform/sync-engine-client/merge-preparation';
import {
  runLocalSchemaProgram,
  runMergeProgram,
} from '@platform/sync-engine-client/run-merge-program';
import { exampleLocalSchema } from '@platform/sync-engine-harness/local-schema';
import { setNote } from '@platform/sync-engine-harness/mutations';
import { createStoragePressureController } from '@platform/sync-engine-harness/storage-pressure';
import { isWireRecord } from '@platform/sync-engine-harness/wire-record';
import { SCHEMA_EPOCH } from '@platform/sync-engine-snapshots-client/local-schema';

function openOffline(db: SqlClient, options: MigrateLocalSchemaOptions = {}) {
  const time = createHarnessClock({
    startMs: Date.parse('2026-11-01T09:00:01Z'),
  });
  const createId = () => 'id';
  const env = {
    actorId: 'alice',
    deviceId: 'device',
    accountId: 'alice',
    isAnon: false,
    now: () => new Date(time.clock.now()),
    createId,
  };
  registerMergeProgram(env, 'program-test.js', false);
  const offline = async () => {
    throw new Error('offline');
  };
  return createLocalSyncEngine({
    db,
    ...options,
    localSchema: { ...exampleLocalSchema, ownerProgram: true },
    mutationRegistry: { setNote },
    getMutationEnv: () => env,
    getClientId: () => 'device',
    sessionQueries: [],
    postQueries: offline,
    postMutations: offline,
    isAuthRevoked: () => false,
    deleteDatabase: async () => undefined,
    now: time.clock.now,
    timers: time.timers,
    createId,
  });
}

function isSchemaInput(value: unknown): value is MergeProgramInput {
  return (
    isWireRecord(value) &&
    'identity' in value &&
    'clientId' in value &&
    'nowIso' in value &&
    'gamesLoaded' in value &&
    'work' in value &&
    isWireRecord(value['work']) &&
    'kind' in value['work'] &&
    value['work']['kind'] === 'schema'
  );
}

type Fault = 'unavailable' | 'wrong version' | 'lost reply' | 'replay failure';

function remote(raw: SqlClient, fault?: Fault) {
  const calls: string[] = [];
  const replay = (client: SqlClient, input: MergeProgramInput) =>
    runMergeProgram(
      client,
      input,
      () => 'id',
      async () => {
        if (fault === 'replay failure') throw new Error('failed during replay');
        return { registry: { setNote }, services: {} };
      }
    );
  const db: SqlClient = {
    connect: () => raw.connect(),
    disconnect: () => raw.disconnect(),
    query: (q) => {
      calls.push('query');
      return raw.query(q);
    },
    run: (q) => {
      calls.push('run');
      return raw.run(q);
    },
    prepare: (q) => raw.prepare(q),
    transaction: (fn) =>
      raw.transaction(async (tx) => {
        calls.push('begin');
        transactionPrograms.set(tx, async ({ module, input }) => {
          calls.push('program');
          expect(module).toBe('program-test.js');
          if (fault === 'unavailable') return null;
          if (!isSchemaInput(input)) throw new Error('Missing schema input');
          const result = await runLocalSchemaProgram(
            tx,
            structuredClone(input),
            exampleLocalSchema,
            replay
          );
          if (fault === 'lost reply') throw new Error('owner lost');
          if (fault === 'wrong version') return { ...result, targetVersion: 0 };
          return structuredClone(result);
        });
        try {
          const result = await fn(tx);
          calls.push('commit');
          return result;
        } catch (error) {
          calls.push('rollback');
          throw error;
        } finally {
          transactionPrograms.delete(tx);
        }
      }),
  };
  return { db, calls };
}

const oneProgram = ['begin', 'program', 'commit'];
const target = getLocalSchemaTargetVersion();

async function version(db: SqlClient) {
  const [row] = await db.query(
    unsafe<{ user_version: number }>('PRAGMA user_version')
  );
  return row?.user_version;
}

async function notes(db: SqlClient) {
  return db.query(
    sql<{ id: string; body: string }>`SELECT id, body FROM notes ORDER BY id`
  );
}

async function seed(db: SqlClient) {
  await migrateLocalSchema(db, exampleLocalSchema);
  await db.run(unsafe(`PRAGMA user_version = ${target - 1000}`));
  await db.run(sql`INSERT INTO sync_engine_mutations (id, name, args, client_id, seq, created_at)
    VALUES ('m1', 'setNote', '{"id":"n1","body":"milk"}', 'device', 1, '2026-11-01T08:59:59Z'),
    ('m2', 'setNote', '{"id":"n2","body":"other"}', 'elsewhere', 1, '2026-11-01T08:59:59Z')`);
  await db.run(sql`INSERT INTO notes (id, body) VALUES ('cached', 'stale')`);
  await db.run(
    sql`INSERT INTO sync_engine_staged_blobs (id, blob_id) VALUES ('durable','photo')`
  );
}

test('cold and warm boot keep SQL and the catalog in a single owner program without downgrading', async () => {
  const raw = SqlClientImplBunSqlite.openMemory();
  try {
    const { db, calls } = remote(raw);
    await (await openOffline(db)).disconnect();
    expect(calls.splice(0)).toEqual(oneProgram);
    expect(await version(raw)).toBe(target);
    await raw.run(unsafe(`PRAGMA user_version = ${target + 1000}`));
    await raw.run(sql`INSERT INTO notes (id, body) VALUES ('cached', 'kept')`);
    await (await openOffline(db)).disconnect();
    expect(calls).toEqual(oneProgram);
    expect(await version(raw)).toBe(target + 1000);
    expect(await notes(raw)).toEqual([{ id: 'cached', body: 'kept' }]);
  } finally {
    await raw.disconnect();
  }
});

test.each(['epoch', 'missing table', 'replay marker'] as const)(
  'offline recovery after %s and explicit cache clear replay only this device inside the owner transaction',
  async (repair) => {
    const raw = SqlClientImplBunSqlite.openMemory();
    try {
      await seed(raw);
      if (repair !== 'epoch')
        await raw.run(unsafe(`PRAGMA user_version = ${target}`));
      if (repair === 'missing table') await raw.run(sql`DROP TABLE notes`);
      if (repair === 'replay marker') {
        await raw.run(sql`DELETE FROM notes`);
        await raw.run(
          sql`UPDATE sync_engine_mutations SET cache_replay_required=1`
        );
      }
      const { db, calls } = remote(raw);
      const engine = await openOffline(db);
      try {
        expect(calls.splice(0)).toEqual(oneProgram);
        expect(await notes(raw)).toEqual([{ id: 'n1', body: 'milk' }]);
        await engine.clearLocalData({ reason: 'cache' });
        expect(calls).toEqual(oneProgram);
        expect(await notes(raw)).toEqual([{ id: 'n1', body: 'milk' }]);
        expect(
          await raw.query(
            sql<{
              id: string;
              cache_replay_required: number | null;
            }>`SELECT id, cache_replay_required FROM sync_engine_mutations WHERE deleted_at IS NULL ORDER BY id`
          )
        ).toEqual([
          { id: 'm1', cache_replay_required: null },
          { id: 'm2', cache_replay_required: 1 },
        ]);
        expect(
          await raw.query(
            sql<{ id: string }>`SELECT id FROM sync_engine_staged_blobs`
          )
        ).toEqual([{ id: 'durable' }]);
      } finally {
        await engine.disconnect();
      }
    } finally {
      await raw.disconnect();
    }
  }
);

test.each(['wrong version', 'lost reply', 'replay failure'] as const)(
  'a %s rolls back the epoch, cache and replay together without retrying on the UI',
  async (fault) => {
    const raw = SqlClientImplBunSqlite.openMemory();
    try {
      await seed(raw);
      const { db, calls } = remote(raw, fault);
      await expect(openOffline(db)).rejects.toThrow(
        /Invalid local schema program response|owner lost|failed during replay/
      );
      expect(calls).toEqual(['begin', 'program', 'rollback']);
      expect(await version(raw)).toBe(target - 1000);
      expect(await notes(raw)).toEqual([{ id: 'cached', body: 'stale' }]);
      expect(
        await raw.query(
          sql<{
            id: string;
          }>`SELECT id FROM sync_engine_mutations WHERE cache_replay_required IS NULL ORDER BY id`
        )
      ).toEqual([{ id: 'm1' }, { id: 'm2' }]);
      await (await openOffline(remote(raw).db)).disconnect();
      expect(await notes(raw)).toEqual([{ id: 'n1', body: 'milk' }]);
    } finally {
      await raw.disconnect();
    }
  }
);

test('a missing module declines before work and uses the local migration offline', async () => {
  const raw = SqlClientImplBunSqlite.openMemory();
  try {
    await seed(raw);
    const { db, calls } = remote(raw, 'unavailable');
    await (await openOffline(db)).disconnect();
    expect(calls.slice(0, 3)).toEqual(['begin', 'program', 'rollback']);
    expect(await notes(raw)).toEqual([{ id: 'n1', body: 'milk' }]);
    expect(await version(raw)).toBe(target);
  } finally {
    await raw.disconnect();
  }
});

test('custom epochs and phase callbacks stay on the calling client', async () => {
  const raw = SqlClientImplBunSqlite.openMemory();
  try {
    const { db, calls } = remote(raw);
    const phases: string[] = [];
    const future = SCHEMA_EPOCH + 1;
    await (await openOffline(db, { schemaEpoch: future })).disconnect();
    expect(await version(raw)).toBe(getLocalSchemaTargetVersion(future));
    await (
      await openOffline(db, {
        onLocalMigratePhase: (phase) => {
          phases.push(phase);
        },
      })
    ).disconnect();
    expect(phases).toEqual(['before', 'afterEnsure', 'done']);
    expect(calls).not.toContain('program');
    expect(await version(raw)).toBe(getLocalSchemaTargetVersion(future));
  } finally {
    await raw.disconnect();
  }
});

test('the owner rejects an incompatible target before changing any table', async () => {
  const raw = SqlClientImplBunSqlite.openMemory();
  try {
    await seed(raw);
    await expect(
      raw.transaction((tx) =>
        runLocalSchemaProgram(
          tx,
          {
            identity: {
              actorId: 'alice',
              accountId: 'alice',
              deviceId: 'device',
              isAnon: false,
            },
            clientId: 'device',
            gamesLoaded: false,
            nowIso: '2026-11-01T09:00:01Z',
            work: {
              kind: 'schema',
              action: 'clear',
              targetVersion: target + 1000,
            },
          },
          exampleLocalSchema,
          async () => null
        )
      )
    ).rejects.toThrow('Invalid local schema program request');
    expect(await notes(raw)).toEqual([{ id: 'cached', body: 'stale' }]);
  } finally {
    await raw.disconnect();
  }
});

test('signing out withdraws only this device’s uploads before rebuilding the cache', async () => {
  const raw = SqlClientImplBunSqlite.openMemory();
  try {
    await seed(raw);
    const { db } = remote(raw);
    const engine = await openOffline(db);
    try {
      await engine.clearLocalData({ reason: 'signed-out' });
      expect(await notes(raw)).toEqual([]);
      expect(
        await raw.query(
          sql<{
            id: string;
          }>`SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL`
        )
      ).toEqual([{ id: 'm2' }]);
    } finally {
      await engine.disconnect();
    }
  } finally {
    await raw.disconnect();
  }
});

// regression: local-copy-lost-its-tables
test('storage that fails at any write of a clear leaves this device’s copy whole', async () => {
  const clearFailingAt = async (write: number) => {
    const raw = SqlClientImplBunSqlite.openMemory();
    const storage = createStoragePressureController();
    const engine = await openOffline(
      storage.wrap('device', remote(raw, 'unavailable').db)
    );
    try {
      await raw.run(
        sql`INSERT INTO notes (id, body) VALUES ('cached', 'kept')`
      );
      storage.arm('device', 'tornTxnAfterStatement', write);
      const outcome = await engine.clearLocalData({ reason: 'cache' }).then(
        () => 'cleared',
        () => 'failed'
      );
      return { outcome, notes: await notes(raw) };
    } finally {
      await engine.disconnect();
      await raw.disconnect();
    }
  };
  const kept = [{ id: 'cached', body: 'kept' }];
  let writes = 0;
  for (let write = 1; write <= 100 && writes === 0; write += 1) {
    const { outcome, notes: left } = await clearFailingAt(write);
    expect(left).toEqual(outcome === 'failed' ? kept : []);
    if (outcome === 'cleared') writes = write;
  }
  expect(writes).toBeGreaterThan(exampleLocalSchema.cacheTableNames.length);
});
