import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { envelope, localPorts } from '@platform/actor-shared/actor-protocol';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { applyFullMerge } from '@platform/sync-engine-client/merge';
import { registerMergeProgram } from '@platform/sync-engine-client/merge-preparation';
import { runMergeProgram } from '@platform/sync-engine-client/run-merge-program';
import { createSweepEntry } from '@platform/sync-engine-client/subscription-pending';
import { runSubscriptionSweep } from '@platform/sync-engine-client/subscription-runtime-sweep';
import { createSyncHttpClient } from '@platform/sync-engine-client/sync-http-client';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { DEFAULT_RETENTION_LIMITS } from '@platform/sync-engine-snapshots-client/result-retention';
import { createScopeActivity } from '@platform/sync-engine-snapshots-client/scope-activity';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import {
  isPackedTables,
  type SyncQueryResponse,
  unpackTables,
} from '@platform/sync-engine-wire-client/query-wire-response';
import decodeEntry from '@platform/sync-engine-wire-client/sync-decode.actor';
import entry from '@platform/sync-engine-wire-client/sync-wire.actor';
import {
  decodeSync,
  queryChunks,
} from '@platform/sync-engine-wire-client/sync-wire-client';
import { mergeDepsDouble, unexpectedCall } from './engine-doubles';
import { programDb } from './merge-program.fixture';

const spec = { name: 'notes', params: {} };
function snapshot(count: number) {
  return {
    status: 'ok' as const,
    checkpoint: '42',
    hash: 'h42',
    tables: {
      notes: Array.from({ length: count }, (_, i) => ({
        id: String(i),
        body: `🪁 note ${String(i)}`,
      })),
    },
  };
}

function wireHost() {
  const replies: unknown[] = [];
  const servers: ReturnType<typeof localPorts>[1][] = [];
  const uninstall = installActorHost((name) => {
    const start =
      name === 'sync-wire'
        ? entry
        : name === 'sync-decode'
          ? decodeEntry
          : undefined;
    if (!start) return null;
    const [client, server] = localPorts();
    servers.push(server);
    start({
      ...server,
      post(raw) {
        const frame = envelope(raw);
        if (frame?.kind === 'result') replies.push(frame.data);
        server.post(raw);
      },
    });
    return client;
  });
  return {
    replies,
    async [Symbol.asyncDispose]() {
      uninstall();
      for (const server of servers) server.close();
      await queryChunks([spec]);
      await decodeSync(Response.json({ responses: [] }), 0);
    },
  };
}

function http(responses: readonly unknown[]) {
  const { timers, clock } = createHarnessClock();
  const tokens: (string | null)[] = [];
  const client = createSyncHttpClient({
    getBaseUrl: () => 'https://sync.test',
    fetchFn: async (_, init) => {
      tokens.push(new Headers(init?.headers).get('Authorization'));
      if (tokens.length === 1)
        return Response.json({ reason: 'expired' }, { status: 401 });
      return Response.json({ responses });
    },
    auth: {
      getAccountId: () => 'actor',
      getDeviceId: () => 'device',
      getSessionToken: () => 'old',
    },
    getFreshAuthToken: async () => 'fresh',
    now: clock.now,
    timers,
  });
  return { client, tokens };
}

function requirePacked(reply: SyncQueryResponse | undefined) {
  if (
    reply?.status !== 'ok' ||
    !('tables' in reply) ||
    !isPackedTables(reply.tables)
  )
    throw new Error('Expected packed snapshot');
  return {
    checkpoint: reply.checkpoint,
    hash: reply.hash,
    tables: reply.tables,
  };
}

async function openNotes() {
  const raw = SqlClientImplEmulatesSqlite.open();
  await ensureFrameworkSchema(raw);
  await raw.run(sql`CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT)`);
  return { raw, [Symbol.asyncDispose]: () => raw.disconnect() };
}

function owner(raw: SqlClient, execute: Parameters<typeof programDb>[1]) {
  const programs: unknown[] = [];
  const db = programDb(raw, (tx, input) => {
    programs.push(input);
    return execute(tx, input);
  });
  const deps = { ...mergeDepsDouble(db), bus: createTableChangeBus() };
  registerMergeProgram(deps.env, 'program-test.js', false);
  const emitted: string[][] = [];
  deps.bus.subscribe((tables) => emitted.push([...tables]));
  return { deps, programs, emitted };
}

test('a renewed HTTP sweep sends the owner an opaque snapshot and publishes its commit once', async () => {
  await using wire = wireHost();
  await using notes = await openNotes();
  const { raw } = notes;
  const { deps, programs, emitted } = owner(raw, (tx, input) =>
    runMergeProgram(tx, input, unexpectedCall, unexpectedCall)
  );
  const { client, tokens } = http([snapshot(4096)]);
  const answered: SyncQueryResponse[] = [];
  const item = createSweepEntry(spec, 'scope');
  await runSubscriptionSweep(
    {
      db: deps.db,
      getMergeDeps: () => deps,
      postQueries: client.postQueries,
      onAnswered: (_, response) => answered.push(response),
      onError: unexpectedCall,
      onSynced: () => {},
      ensureBusWatch: () => {},
      isRunning: () => true,
      activity: createScopeActivity(),
      cleanScopes: new Set(),
      pinnedScopes: () => new Set(),
      retention: DEFAULT_RETENTION_LIMITS,
      recordSources: unexpectedCall,
    },
    [item]
  );
  expect(tokens).toEqual(['Bearer old', 'Bearer fresh']);
  expect(wire.replies.length).toBeGreaterThanOrEqual(2);
  expect(programs.length).toBeGreaterThan(1);
  expect(requirePacked(answered[0]).tables.rowCount).toBe(4096);
  for (const boundary of [...wire.replies, answered[0], ...programs]) {
    expect(JSON.stringify(boundary).length).toBeLessThan(512);
  }
  expect(item.firstDone).toBe(true);
  expect(emitted).toHaveLength(1);
  expect(emitted[0]).toContain('notes');
  expect(
    await raw.query(sql<{ n: number }>`SELECT count(*) AS n FROM notes`)
  ).toEqual([{ n: 4096 }]);
  expect(
    await raw.query(
      sql<{ body: string }>`SELECT body FROM notes WHERE id = '4095'`
    )
  ).toEqual([{ body: '🪁 note 4095' }]);
  expect(
    await raw.query(
      sql<{
        last_checkpoint: string;
        last_hash: string;
      }>`SELECT last_checkpoint, last_hash FROM sync_engine_scope_meta WHERE scope_hash = 'scope'`
    )
  ).toEqual([{ last_checkpoint: '42', last_hash: 'h42' }]);
});

test('mixed query batches separate snapshots by scope and keep result values and retry notices available', async () => {
  await using _wire = wireHost();
  const small = { ...snapshot(2), checkpoint: '43', hash: 'h43' };
  const large = snapshot(1024);
  const controls: SyncQueryResponse[] = [
    { status: 'not_modified' },
    { status: 'denied' },
    { status: 'retry_later', code: 'busy', retryAfterMs: 250 },
    {
      status: 'ok',
      checkpoint: '44',
      hash: 'h44',
      result: {
        value: 123,
        sources: ['notes'],
        sourceAsOf: null,
        period: null,
      },
    },
  ];
  const { client } = http([large, small, ...controls]);
  const [first, second, ...rest] = await client.postQueries(
    Array.from({ length: controls.length + 2 }, () => spec)
  );
  expect(rest).toEqual(controls);
  for (const [reply, expected] of [
    [first, large],
    [second, small],
  ] as const) {
    const packed = requirePacked(reply);
    expect(packed.tables.rowCount).toBe(expected.tables.notes.length);
    expect(await unpackTables(packed.tables, packed)).toEqual(expected.tables);
  }
});

test('a missing owner falls back locally only after a clean rollback, stale and failed replies never replay', async () => {
  await using _wire = wireHost();
  const { client, tokens } = http([snapshot(1024)]);
  const [reply] = await client.postQueries([spec]);
  const packed = requirePacked(reply);
  await using notes = await openNotes();
  let mode: 'lost' | 'stale' | 'missing' = 'lost';
  let current = true;
  const { deps, programs, emitted } = owner(notes.raw, async (tx, input) => {
    if (mode === 'missing') return null;
    const result = await runMergeProgram(
      tx,
      input,
      unexpectedCall,
      unexpectedCall
    );
    if (mode === 'lost') throw new Error('lost reply');
    current = false;
    return result;
  });
  const full = { ...packed, scopeHash: 'scope', isCurrent: () => current };
  const count = () =>
    notes.raw.query(sql<{ n: number }>`SELECT count(*) AS n FROM notes`);
  await expect(applyFullMerge(deps, full)).rejects.toThrow('lost reply');
  expect(await count()).toEqual([{ n: 0 }]);
  mode = 'stale';
  expect(await applyFullMerge(deps, full)).toBe('stale');
  expect(await count()).toEqual([{ n: 0 }]);
  expect(emitted).toEqual([]);
  current = true;
  mode = 'missing';
  expect(await applyFullMerge(deps, full)).toBe('applied');
  expect(await count()).toEqual([{ n: 1024 }]);
  expect(programs.length).toBeGreaterThanOrEqual(3);
  expect(emitted).toHaveLength(1);
  expect(tokens).toHaveLength(2);
});

test('the owner rejects mismatched envelopes and invalid row ids before committing', async () => {
  await using _wire = wireHost();
  const invalid = snapshot(1024);
  invalid.tables.notes.push({ id: '', body: 'invalid' });
  const { client } = http([invalid]);
  const [reply] = await client.postQueries([spec]);
  const packed = requirePacked(reply);
  await using notes = await openNotes();
  const { deps, emitted } = owner(notes.raw, (tx, input) =>
    runMergeProgram(tx, input, unexpectedCall, unexpectedCall)
  );
  const full = { ...packed, scopeHash: 'scope' };
  await expect(
    applyFullMerge(deps, { ...full, hash: 'other' })
  ).rejects.toThrow('Mismatched entity snapshot');
  await expect(
    applyFullMerge(deps, { ...full, tables: { ...packed.tables, rowCount: 1 } })
  ).rejects.toThrow('Mismatched entity counts');
  await expect(applyFullMerge(deps, full)).rejects.toThrow('row id required');
  expect(
    await notes.raw.query(sql<{ n: number }>`SELECT count(*) AS n FROM notes`)
  ).toEqual([{ n: 0 }]);
  expect(
    await notes.raw.query(
      sql<{ n: number }>`SELECT count(*) AS n FROM sync_engine_scope_meta`
    )
  ).toEqual([{ n: 0 }]);
  expect(emitted).toEqual([]);
});

test('small replies and workerless HTTP queries retain their ordinary table arrays', async () => {
  const large = snapshot(1024);
  expect(await http([large]).client.postQueries([spec])).toEqual([large]);
  await using _wire = wireHost();
  const small = snapshot(1);
  expect(await http([small]).client.postQueries([spec])).toEqual([small]);
  await expect(
    http([
      { ...small, tables: { bytes: {}, rowCount: 1, tableCount: 1 } },
    ]).client.postQueries([spec])
  ).rejects.toThrow('invalid snapshot');
});
