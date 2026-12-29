import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  defineQuery,
  resolveQueryHydrates,
} from '@platform/sync-engine-shared/define-query';
import type {
  Mutation,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';

const schema = registerTables(
  ['fence_notes', 'fence_labels'].map((name) =>
    defineTable({ domain: 'fence', name, columns: { body: 'text' } })
  )
);

const readNotes = defineQuery({
  name: 'fenceNotes',
  run: async () => ({ fence_notes: [] }),
});
const readLabels = defineQuery({
  name: 'fenceLabels',
  run: async () => ({ fence_labels: [] }),
});

const args = {
  '~standard': {
    version: 1 as const,
    vendor: 'example',
    validate: () => ({ value: {} }),
  },
};

const addLabel = defineMutation({
  name: 'addFenceLabel',
  args,
  async run({ tx }) {
    await tx.run(
      sql`INSERT INTO fence_labels (id, body) VALUES (${'mine'}, ${'saved'})`
    );
  },
});

const sendReport = defineMutation({
  name: 'sendFenceReport',
  args,
  async run() {},
});

const askServer = defineMutation({
  name: 'askFenceServer',
  execution: 'server',
  args,
  result: args,
});

const registry: MutationRegistry = {
  addFenceLabel: addLabel,
  sendFenceReport: sendReport,
  askFenceServer: askServer,
};

function row(id: string, body: string) {
  return {
    id,
    body,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    deleted_at: null,
  };
}

function answer(name: string, body: string): QueryResponse {
  const table = name === 'fenceNotes' ? 'fence_notes' : 'fence_labels';
  return {
    status: 'ok',
    checkpoint: body,
    hash: `${table}:${body}`,
    tables: { [table]: [row('theirs', body)] },
  };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 500; turn += 1) await Promise.resolve();
}

type FirstAnswer = (names: readonly string[]) => readonly QueryResponse[];

function deviceEnv(createId: () => string, now: () => number) {
  return {
    actorId: 'alice',
    deviceId: 'device',
    accountId: 'alice',
    isAnon: false,
    now: () => new Date(now()),
    createId,
  };
}

async function openLoadingDevice() {
  await Promise.all([readNotes, readLabels].map(resolveQueryHydrates));
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  const time = createHarnessClock({ startMs: 1_000 });
  let ids = 0;
  const createId = () =>
    `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`;
  const env = deviceEnv(createId, time.clock.now);
  const asked: string[][] = [];
  const loading = Promise.withResolvers<readonly QueryResponse[]>();
  const engine = await createLocalSyncEngine({
    db,
    localSchema: {
      domainSchema: schema,
      cacheTableNames: ['fence_notes', 'fence_labels'],
    },
    mutationRegistry: registry,
    queryRegistry: { fenceNotes: readNotes, fenceLabels: readLabels },
    getMutationEnv: () => env,
    getClientId: () => 'device',
    sessionQueries: [
      { name: 'fenceNotes', params: {} },
      { name: 'fenceLabels', params: {} },
    ],
    postQueries: async (requests) => {
      asked.push(requests.map((request) => request.name));
      if (asked.length === 1) return loading.promise;
      return requests.map((request) => answer(request.name, 'fresh'));
    },
    postMutations: async (rows) => ({
      ok: true,
      serverTimeMs: 0,
      ackSeq: rows.at(-1)?.seq ?? 0,
      verdicts: rows.map((sent) => ({
        mutationId: sent.id,
        status: 'applied' as const,
      })),
    }),
    isAuthRevoked: () => false,
    deleteDatabase: async () => undefined,
    now: time.clock.now,
    timers: time.timers,
    createId,
    reconcileIntervalMs: 0,
  });
  await engine.connect();
  await settle();
  const client = createMutationClient({
    db: engine.db,
    registry,
    env,
    ids: { clientId: 'device' },
    connectivity: { isOnline: () => true },
    createId,
    onQueued: () => engine.wakeUploads(),
  });
  return { db, engine, client, asked, loading };
}

async function saveWhileLoading(
  mutation: Mutation<object>,
  first: FirstAnswer
) {
  const { db, engine, client, asked, loading } = await openLoadingDevice();
  await client.mutate(mutation, {});
  await settle();
  loading.resolve(first(asked[0] ?? []));
  await settle();
  const notes = await db.query(
    sql<{ body: string }>`SELECT body FROM fence_notes WHERE id = ${'theirs'}`
  );
  const labels = await db.query(
    sql<{ body: string }>`SELECT body FROM fence_labels WHERE id = ${'theirs'}`
  );
  await engine.disconnect();
  await db.disconnect();
  return { asked, notes: notes[0]?.body, labels: labels[0]?.body };
}

// regression: saved-change-discards-whole-load
test('a saved change asks again only for what it wrote', async () => {
  const seen = await saveWhileLoading(addLabel, (names) =>
    names.map((name) => answer(name, 'in-flight'))
  );
  expect(seen.asked).toEqual([['fenceNotes', 'fenceLabels'], ['fenceLabels']]);
  expect(seen.notes).toBe('in-flight');
  expect(seen.labels).toBe('fresh');
});

test('a change the device cannot see the effect of asks for everything again', async () => {
  const seen = await saveWhileLoading(sendReport, (names) =>
    names.map((name) => answer(name, 'in-flight'))
  );
  expect(seen.asked).toEqual([
    ['fenceNotes', 'fenceLabels'],
    ['fenceNotes', 'fenceLabels'],
  ]);
  expect(seen.notes).toBe('fresh');
});

// regression: accepted-action-rereads-everything
test('an action that waits for the server to carry it out asks for nothing again', async () => {
  const seen = await saveWhileLoading(askServer, (names) =>
    names.map((name) => answer(name, 'in-flight'))
  );
  expect(seen.asked).toEqual([['fenceNotes', 'fenceLabels']]);
  expect(seen.notes).toBe('in-flight');
  expect(seen.labels).toBe('in-flight');
});

test('a refusal read before the save was confirmed is asked again', async () => {
  const seen = await saveWhileLoading(addLabel, (names) =>
    names.map((name) =>
      name === 'fenceNotes'
        ? { status: 'denied' as const }
        : answer(name, 'in-flight')
    )
  );
  expect(seen.asked[1]?.toSorted()).toEqual(['fenceLabels', 'fenceNotes']);
  expect(seen.notes).toBe('fresh');
});
