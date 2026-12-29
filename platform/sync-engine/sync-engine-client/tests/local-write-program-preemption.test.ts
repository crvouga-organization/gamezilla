import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  transactionProgramPreparers,
  transactionPrograms,
} from '@platform/sql-client-shared/statements';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import {
  createMutationClient,
  prefetchMutationCapture,
} from '@platform/sync-engine-client/create-mutation-client';
import { applyRowImages } from '@platform/sync-engine-client/merge';
import { registerMergeProgram } from '@platform/sync-engine-client/merge-preparation';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';

const preemptionNotes = defineTable({
  domain: 'preemption',
  name: 'preemption_notes',
  columns: {
    body: 'text',
  },
});
const preemptionSchema = registerTables([preemptionNotes]);

function noteArgsSchema() {
  return {
    '~standard': {
      version: 1 as const,
      vendor: 'test',
      validate: (value: unknown) => {
        if (
          typeof value === 'object' &&
          value !== null &&
          'id' in value &&
          'body' in value &&
          typeof value.id === 'string' &&
          typeof value.body === 'string'
        ) {
          return { value: { id: value.id, body: value.body } };
        }
        return { issues: [{ message: 'invalid note args' }] };
      },
    },
  };
}

function noteMutation(
  name: string,
  order: string[],
  options?: { readonly startedByApp?: true }
) {
  return defineMutation({
    name,
    ...(options?.startedByApp ? { startedByApp: true } : {}),
    args: noteArgsSchema(),
    async run({ tx }, args) {
      order.push(`${name}:${args.id}`);
      await tx.run(sql`
        INSERT INTO preemption_notes (id, body)
        VALUES (${args.id}, ${args.body})
      `);
    },
  });
}

async function openFixture() {
  const raw = SqlClientImplEmulatesSqlite.open();
  await raw.connect();
  await ensureFrameworkSchema(raw);
  await reconcileSqliteSchema(raw, preemptionSchema);
  let seq = 0;
  const createId = () =>
    `00000000-0000-4000-8000-${(++seq).toString(16).padStart(12, '0')}`;
  const env = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'device-1',
    isAnon: false,
    now: () => new Date('2026-12-26T00:00:00.000Z'),
    createId,
  };
  return { raw, env, createId };
}

function createProgramPrepDb(
  raw: SqlClient,
  events: string[],
  preparedTargets: string[],
  replayGate: { started: PromiseWithResolvers<void>; release: Promise<void> }
): SqlClient {
  let inTransaction = false;
  const db: SqlClient = {
    connect: () => raw.connect(),
    disconnect: () => raw.disconnect(),
    query: (q) => raw.query(q),
    run: (q) => raw.run(q),
    prepare: (q) => raw.prepare(q),
    transaction: async (fn, mode) => {
      if (mode === 'foreground-local-write') {
        const result = await raw.transaction(fn, mode);
        events.push('fg-write');
        return result;
      }
      inTransaction = true;
      try {
        return await raw.transaction(async (tx) => {
          transactionPrograms.set(tx, async () => {
            events.push('merge-program-tx');
            return {
              outcome: 'applied',
              rebased: false,
              changed: [],
              peerEmpty: false,
            };
          });
          return fn(tx);
        }, mode);
      } finally {
        inTransaction = false;
      }
    },
  };
  transactionProgramPreparers.set(db, async ({ input }) => {
    expect(inTransaction).toBe(false);
    const target =
      typeof input === 'object' && input !== null && 'target' in input
        ? String(input.target)
        : 'unknown';
    preparedTargets.push(target);
    if (target === 'replay') {
      replayGate.started.resolve();
      await replayGate.release;
    }
  });
  return db;
}

test('foreground mutation is not blocked when an automatic mutation is queued behind background SQLite work', async () => {
  const { raw, env, createId } = await openFixture();
  await prefetchMutationCapture();
  const order: string[] = [];
  const bgBlocked = Promise.withResolvers<void>();
  let automaticWaiting: (() => void) | null = null;
  let automaticEnteredQueue = false;
  const prioritizedDb: SqlClient = {
    connect: () => raw.connect(),
    disconnect: () => raw.disconnect(),
    query: (q) => raw.query(q),
    run: (q) => raw.run(q),
    prepare: (q) => raw.prepare(q),
    transaction: async (fn, mode) => {
      if (mode !== 'foreground-local-write') {
        automaticEnteredQueue = true;
        automaticWaiting?.();
        await bgBlocked.promise;
      }
      return raw.transaction(fn, mode);
    },
  };
  try {
    const autoMut = noteMutation('auto', order, { startedByApp: true });
    const userMut = noteMutation('user', order);
    const client = createMutationClient({
      db: prioritizedDb,
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });
    const autoQueued = new Promise<void>((resolve) => {
      automaticWaiting = resolve;
    });
    const autoPending = client.mutate(autoMut, { id: 'a1', body: 'bg' });
    await autoQueued;
    expect(automaticEnteredQueue).toBe(true);

    const fgResult = await client.mutate(userMut, { id: 'u1', body: 'tap' });
    expect(fgResult.ok).toBe(true);
    expect(order).toEqual(['user:u1']);

    bgBlocked.resolve();
    expect((await autoPending).ok).toBe(true);
    expect(order).toEqual(['user:u1', 'auto:a1']);
    await client.drain();
  } finally {
    bgBlocked.resolve();
    await raw.disconnect();
  }
});

test('merge program prepares replay modules outside the SQLite transaction so foreground writes do not stall', async () => {
  const { raw, env, createId } = await openFixture();
  await prefetchMutationCapture();
  const replayStarted = Promise.withResolvers<void>();
  const releaseReplay = Promise.withResolvers<void>();
  const events: string[] = [];
  const preparedTargets: string[] = [];
  const db = createProgramPrepDb(raw, events, preparedTargets, {
    started: replayStarted,
    release: releaseReplay.promise,
  });
  registerMergeProgram(env, 'program-test.js', false);

  try {
    const client = createMutationClient({
      db,
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });
    expect(
      (await client.mutate(noteMutation('seed', []), { id: 'n1', body: 'a' }))
        .ok
    ).toBe(true);
    events.length = 0;

    const mergePending = applyRowImages(
      {
        db,
        registry: {},
        env,
        bus: createTableChangeBus(),
        clientId: 'device-1',
      },
      { preemption_notes: [{ id: 'n2', body: 'server', deleted_at: null }] }
    );
    await replayStarted.promise;

    expect(
      (await client.mutate(noteMutation('move', []), { id: 'n3', body: 'tap' }))
        .ok
    ).toBe(true);
    expect(events).toEqual(['fg-write']);

    releaseReplay.resolve();
    expect(await mergePending).toBe('applied');
    expect(preparedTargets).toEqual(['base', 'replay']);
    expect(events).toEqual(['fg-write', 'merge-program-tx']);
  } finally {
    releaseReplay.resolve();
    await raw.disconnect();
  }
});
