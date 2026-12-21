import { afterEach, expect, test } from 'bun:test';
import {
  createNoopMeter,
  type Meter,
  type MetricAttributes,
  metrics,
} from '@opentelemetry/api';
import { installSyncPerformance } from '@pkgs/observability-root-shared-ts/metric-contract';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import { createMutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { ensureFrameworkSchema } from '@pkgs/sync-engine-client-ts/local-schema';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';

afterEach(() => metrics.disable());

function localWriteOutcomes(): string[] {
  const outcomes: string[] = [];
  const meter: Meter = {
    ...createNoopMeter(),
    createCounter: () => ({
      add: (_value: number, attributes: MetricAttributes = {}) => {
        if (attributes['app.sync.target'] === 'local-write-tail')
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

// regression: startup-writes-timed-as-own-changes
test('only a change the person makes is timed as their own change', async () => {
  const outcomes = localWriteOutcomes();
  let now = 0;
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
  const slow = () =>
    new Promise<void>((resolve) => {
      now += 200;

      resolve();
    });
  const registerDevice = defineMutation({
    name: 'registerDeviceAtOpening',
    startedByApp: true,
    args: anyArgs,
    run: slow,
  });
  const makeMove = defineMutation({
    name: 'makeMove',
    args: anyArgs,
    run: () =>
      new Promise<void>((resolve) => {
        now += 10;

        resolve();
      }),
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
    await db.disconnect();
  }
});
