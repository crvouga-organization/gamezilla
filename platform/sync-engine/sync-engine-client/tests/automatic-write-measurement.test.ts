import { afterEach, expect, spyOn, test } from 'bun:test';
import {
  createNoopMeter,
  type Meter,
  type MetricAttributes,
  metrics,
} from '@opentelemetry/api';
import { installSyncPerformance } from '@platform/observability-shared/metric-contract';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';

afterEach(() => metrics.disable());

function localWriteOutcomes(target = 'local-write-tail'): string[] {
  const outcomes: string[] = [];
  const meter: Meter = {
    ...createNoopMeter(),
    createCounter: () => ({
      add: (_value: number, attributes: MetricAttributes = {}) => {
        if (attributes['app.sync.target'] === target)
          outcomes.push(String(attributes['app.outcome']));
      },
    }),
  };
  metrics.setGlobalMeterProvider({ getMeter: () => meter });
  return outcomes;
}

const anyArgs = {
  '~standard': {
    version: 1 as const,
    vendor: 'test',
    validate: () => ({ value: {} }),
  },
};

async function openClient() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await ensureFrameworkSchema(db);
  let id = 0;
  const createId = () =>
    `00000000-0000-4000-8000-${(++id).toString(16).padStart(12, '0')}`;
  const client = createMutationClient({
    db,
    createId,
    ids: { clientId: 'device' },
    connectivity: { isOnline: () => true },
    env: {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'device',
      isAnon: false,
      now: () => new Date('2026-12-16T00:00:00.000Z'),
      createId,
    },
  });
  return { client, db, close: () => db.disconnect() };
}

// regression: startup-writes-timed-as-own-changes
test('only a change the person makes is timed as their own change', async () => {
  const outcomes = localWriteOutcomes();
  let now = 0;
  const { client, close } = await openClient();
  const slow = async () => {
    now += 200;
  };
  const registerDevice = defineMutation({
    name: 'registerDeviceAtOpening',
    startedByApp: true,
    args: anyArgs,
    run: slow,
  });
  const makeMove = defineMutation({
    name: 'makeMove',
    args: anyArgs,
    run: async () => {
      now += 10;
    },
  });
  const uninstall = installSyncPerformance(() => now);
  try {
    expect((await client.mutate(registerDevice, {})).ok).toBe(true);
    expect(outcomes).toEqual([]);
    expect((await client.mutate(makeMove, {})).ok).toBe(true);
    expect(outcomes).toEqual(['good']);
    const queuedBehind = client.mutate(registerDevice, {});
    expect((await client.mutate(makeMove, {})).ok).toBe(true);
    await queuedBehind;
    expect(outcomes).toEqual(['good', 'bad']);
  } finally {
    uninstall();
    await close();
  }
});

test('a wait for the database is counted apart from the change itself', async () => {
  const waits = localWriteOutcomes('local-write-wait-fast');
  let now = 0;
  const { client, db, close } = await openClient();
  const makeMove = defineMutation({
    name: 'makeMove',
    args: anyArgs,
    run: async () => {
      now += 60;
    },
  });
  const uninstall = installSyncPerformance(() => now);
  try {
    expect((await client.mutate(makeMove, {})).ok).toBe(true);
    expect(waits).toEqual(['good']);
    const transaction = db.transaction.bind(db);
    spyOn(db, 'transaction').mockImplementationOnce((run, mode) => {
      now += 200;
      return transaction(run, mode);
    });
    expect((await client.mutate(makeMove, {})).ok).toBe(true);
    expect(waits).toEqual(['good', 'bad']);
  } finally {
    uninstall();
    await close();
  }
});
