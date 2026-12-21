import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createLocalSyncEngine } from '@pkgs/sync-engine-client-ts/create-local-sync-engine';
import { createMutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import {
  defineQuery,
  resolveQueryHydrates,
} from '@pkgs/sync-engine-shared-ts/define-query';
import type { MutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { QueryResponse } from '@pkgs/sync-engine-shared-ts/v2';

const schema = registerTables(
  ['fence_notes', 'fence_labels'].map((name) =>
    defineTable({ domain: 'fence', name, columns: { body: 'text' } })
  )
);

const readNotes = defineQuery({
  name: 'fenceNotes',
  run: () => Promise.resolve({ fence_notes: [] }),
});
const readLabels = defineQuery({
  name: 'fenceLabels',
  run: () => Promise.resolve({ fence_labels: [] }),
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
  run() {
    return Promise.resolve();
  },
});

const registry: MutationRegistry = {
  addFenceLabel: addLabel,
  sendFenceReport: sendReport,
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

function appliedMutations(
  rows: readonly { readonly id: string; readonly seq: number }[]
) {
  return Promise.resolve({
    ok: true,
    serverTimeMs: 0,
    ackSeq: rows.at(-1)?.seq ?? 0,
    verdicts: rows.map((sent) => ({
      mutationId: sent.id,
      status: 'applied' as const,
    })),
  });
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
    postQueries: (requests) =>
      new Promise((resolve) => {
        asked.push(requests.map((request) => request.name));
        if (asked.length === 1) {
          resolve(loading.promise);
          return;
        }
        resolve(requests.map((request) => answer(request.name, 'fresh')));
      }),
    postMutations: appliedMutations,
    isAuthRevoked: () => false,
    deleteDatabase: () => Promise.resolve(undefined),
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

async function saveWhileLoading(mutation: typeof addLabel, first: FirstAnswer) {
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
