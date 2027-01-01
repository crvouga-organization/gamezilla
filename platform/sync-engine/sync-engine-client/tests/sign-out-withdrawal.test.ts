import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { reviewPendingMutations } from '@platform/sync-engine-client/cancel-unaccepted-mutation';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import { syncEngineLocalSchema } from '@platform/sync-engine-shared/tables';

const NOW = '2026-11-01T08:59:59Z';
type Phase = 'select' | 'write';

async function queue(db: SqlClient, id: string, clientId: string, seq: number) {
  await db.run(sql`
    INSERT INTO sync_engine_mutations (id, name, args, client_id, seq, created_at)
    VALUES (${id}, 'edit', '{}', ${clientId}, ${seq}, ${NOW})
  `);
}

function boot(
  db: SqlClient,
  identity: { accountId: string; deviceId: string },
  attach?: () => void
) {
  const { clock, timers } = createHarnessClock();
  return createLocalSyncEngine({
    db,
    localSchema: { domainSchema: syncEngineLocalSchema, cacheTableNames: [] },
    mutationRegistry: {},
    getMutationEnv: () => ({
      actorId: identity.accountId,
      deviceId: identity.deviceId,
      accountId: identity.accountId,
      isAnon: false,
      now: () => new Date(clock.now()),
      createId: () => 'id',
    }),
    getClientId: () => identity.deviceId,
    sessionQueries: [],
    postQueries: async () => [],
    postMutations: async () => {
      throw new Error('offline');
    },
    isAuthRevoked: () => false,
    deleteDatabase: async () => undefined,
    now: clock.now,
    timers,
    createId: () => 'id',
    reconcileIntervalMs: 0,
    enableMutationUpload: false,
    ...(attach && {
      push: {
        queryRegistry: {},
        createPubSub: () => {
          attach();
          return null;
        },
        getChannelsCtx: () => ({ actorId: identity.accountId }),
      },
    }),
  });
}

async function openDevice(attach?: () => void) {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  const identity = {
    accountId: 'alice',
    deviceId: 'phone',
    session: 'original',
  };
  let observe: ((phase: Phase) => void) | undefined;
  const engine = await boot(
    interruptTransaction(db, (phase) => observe?.(phase)),
    identity,
    attach
  );
  await engine.connect();
  await queue(db, 'mine', 'phone', 1);
  await queue(db, 'theirs', 'tablet', 1);
  const owner = {
    accountId: 'alice',
    clientId: 'phone',
    isCurrent: () => identity.session === 'original',
  };
  return {
    identity,
    db,
    engine,
    owner,
    interrupt: (after: Phase, change: () => void) => {
      observe = (phase) => {
        if (phase !== after) return;
        observe = undefined;
        change();
      };
    },
    pending: async () =>
      (
        await db.query(sql<{ id: string }>`
      SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL ORDER BY id
    `)
      ).map((row) => row.id),
    async [Symbol.asyncDispose]() {
      await engine.disconnect();
      await db.disconnect();
    },
  };
}

type Device = Awaited<ReturnType<typeof openDevice>>;

async function startDiscard({ engine, owner }: Device) {
  const entered = Promise.withResolvers<void>();
  const drain = Promise.withResolvers<void>();
  const unregister = engine.registerMutationDrain(() => {
    entered.resolve();
    return drain.promise;
  });
  const abort = new AbortController();
  const done = engine.clearLocalData({
    reason: 'signed-out',
    owner,
    signal: abort.signal,
  });
  await entered.promise;
  unregister();
  return { abort, done, release: drain.resolve };
}

test('a cancelled drain preserves later writes and restores sync for the current owner', async () => {
  await using device = await openDevice();
  const { abort, done, release } = await startDiscard(device);
  abort.abort();
  await expect(done).rejects.toMatchObject({ name: 'AbortError' });
  await queue(device.db, 'after', 'phone', 2);
  release();
  expect(await device.pending()).toEqual(['after', 'mine', 'theirs']);
  expect(device.engine.status.getSnapshot().connection).not.toBe(
    'disconnected'
  );
});

test('a retry can finish before the cancelled drain releases without touching the next edit', async () => {
  await using device = await openDevice();
  const previous = await startDiscard(device);
  previous.abort.abort();
  await expect(previous.done).rejects.toMatchObject({ name: 'AbortError' });
  const retry = await startDiscard(device);
  retry.release();
  await retry.done;
  expect(await device.pending()).toEqual(['theirs']);
  await queue(device.db, 'after', 'phone', 2);
  previous.release();
  expect(await device.pending()).toEqual(['after', 'theirs']);
});

test.each(['accountId', 'deviceId', 'session'] as const)(
  'a different %s during the drain keeps both queues and cannot resume the previous owner',
  async (field) => {
    await using device = await openDevice();
    const { done, release } = await startDiscard(device);
    device.identity[field] = field === 'deviceId' ? 'tablet' : 'replacement';
    release();
    await expect(done).rejects.toThrow(/changed/i);
    expect(await device.pending()).toEqual(['mine', 'theirs']);
    expect(device.engine.status.getSnapshot().connection).toBe('disconnected');
  }
);

test('an explicit disconnect outranks the pending discard and its reconnect', async () => {
  await using device = await openDevice();
  const { done, release } = await startDiscard(device);
  const closing = device.engine.disconnect();
  release();
  await closing;
  await expect(done).rejects.toThrow();
  expect(await device.pending()).toEqual(['mine', 'theirs']);
  expect(device.engine.status.getSnapshot().connection).toBe('disconnected');
});

test.each(['accountId', 'deviceId', 'session'] as const)(
  'changing %s while cancelled cleanup restores sync keeps the old engine stopped',
  async (field) => {
    await using device = await openDevice();
    const { abort, done, release } = await startDiscard(device);
    const { status } = device.engine;
    const stop = status.subscribe(() => {
      if (status.getSnapshot().connection === 'connecting')
        device.identity[field] =
          field === 'deviceId' ? 'tablet' : 'replacement';
    });
    try {
      abort.abort();
      await expect(done).rejects.toMatchObject({ name: 'AbortError' });
      expect(device.identity[field]).toBe(
        field === 'deviceId' ? 'tablet' : 'replacement'
      );
      expect(status.getSnapshot().connection).toBe('disconnected');
      expect(await device.pending()).toEqual(['mine', 'theirs']);
    } finally {
      stop();
      release();
    }
  }
);

test('a device switch during live reattachment leaves the original engine offline', async () => {
  let onAttach: (() => void) | undefined;
  await using device = await openDevice(() => onAttach?.());
  const { abort, done, release } = await startDiscard(device);
  onAttach = () => {
    device.identity.deviceId = 'tablet';
  };
  abort.abort();
  await expect(done).rejects.toMatchObject({ name: 'AbortError' });
  release();
  expect(device.identity.deviceId).toBe('tablet');
  expect(await device.pending()).toEqual(['mine', 'theirs']);
  expect(device.engine.status.getSnapshot().connection).toBe('disconnected');
});

test('a fresh approval withdraws only the reviewed device queue', async () => {
  await using device = await openDevice();
  const { done, release } = await startDiscard(device);
  await queue(device.db, 'draining', 'phone', 2);
  release();
  await done;
  expect(await device.pending()).toEqual(['theirs']);
  expect(device.engine.status.getSnapshot().connection).not.toBe(
    'disconnected'
  );
});

test('an approved withdrawal and retry preserve later edits until reviewed again', async () => {
  await using device = await openDevice();
  const { db, engine, owner } = device;
  const approve = async () => ({
    ...owner,
    reviewed: await reviewPendingMutations(db, owner.clientId),
  });
  const reviewed = await approve();
  await queue(db, 'later', 'phone', 2);
  for (let attempt = 0; attempt < 2; attempt++) {
    await engine.clearLocalData({ reason: 'signed-out', owner: reviewed });
    expect(await device.pending()).toEqual(['later', 'theirs']);
  }
  await engine.clearLocalData({ reason: 'signed-out', owner: await approve() });
  expect(await device.pending()).toEqual(['theirs']);
});

function interruptTransaction(
  raw: SqlClient,
  interrupt: (phase: Phase) => void
): SqlClient {
  return {
    connect: () => raw.connect(),
    disconnect: () => raw.disconnect(),
    query: (q) => raw.query(q),
    run: (q) => raw.run(q),
    prepare: (q) => raw.prepare(q),
    transaction: (run, mode) =>
      raw.transaction(
        (tx) =>
          run({
            connect: () => tx.connect(),
            disconnect: () => tx.disconnect(),
            prepare: (q) => tx.prepare(q),
            transaction: (fn, m) => tx.transaction(fn, m),
            query: async (q) => {
              const rows = await tx.query(q);
              if (q.sql.includes('FROM sync_engine_mutations'))
                interrupt('select');
              return rows;
            },
            run: async (q) => {
              const result = await tx.run(q);
              if (q.sql.includes('UPDATE sync_engine_mutations'))
                interrupt('write');
              return result;
            },
          }),
        mode
      ),
  };
}

test.each(['select', 'write'] as const)(
  'cancellation after a transaction %s rolls back the withdrawal',
  async (phase) => {
    await using device = await openDevice();
    const abort = new AbortController();
    device.interrupt(phase, () => abort.abort());
    await expect(
      device.engine.clearLocalData({
        reason: 'signed-out',
        owner: device.owner,
        signal: abort.signal,
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(abort.signal.aborted).toBe(true);
    expect(await device.pending()).toEqual(['mine', 'theirs']);
    expect(device.engine.status.getSnapshot().connection).not.toBe(
      'disconnected'
    );
  }
);

test.each(['accountId', 'deviceId', 'session'] as const)(
  'a different %s during the transaction rolls back the write and keeps the old engine stopped',
  async (field) => {
    await using device = await openDevice();
    device.interrupt('write', () => {
      device.identity[field] = field === 'deviceId' ? 'tablet' : 'replacement';
    });
    await expect(
      device.engine.clearLocalData({
        reason: 'signed-out',
        owner: device.owner,
      })
    ).rejects.toThrow(/changed/i);
    expect(await device.pending()).toEqual(['mine', 'theirs']);
    expect(device.engine.status.getSnapshot().connection).toBe('disconnected');
  }
);
