import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import {
  openPgClient,
  openPgClientWithReadLanes,
} from '@pkgs/sql-client-postgres-server-ts/connect';
import type { PostgresSqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';

const dbScope = createPostgresDbScope('public');

async function yieldMicrotasks(): Promise<void> {
  for (let step = 0; step < 20; step += 1) await Promise.resolve();
}

function stubClient(onDisconnect: () => void): PostgresSqlClient {
  const client: PostgresSqlClient = {
    dbScope,
    connect: async () => undefined,
    disconnect: async () => {
      onDisconnect();
    },
    query: async () => [],
    run: async () => ({ changes: 0, lastInsertRowid: 0 }),
    transaction: (fn) => fn(client),
    prepare: () => {
      throw new Error('unused');
    },
  };
  return client;
}

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-hedged-open-')),
});

afterAll(async () => {
  await pg.stop();
});

test('hedged single-connection open launches a second attempt at 50 ms and closes the stalled loser', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  const real = await openPgClient({
    connectionString: pg.url,
    dbScope,
    skipDefaultPublicPin: true,
  });
  const stalled = Promise.withResolvers<void>();
  const closed: string[] = [];
  let opens = 0;

  const opening = openPgClientWithReadLanes({
    connectionString: pg.url,
    dbScope,
    skipDefaultPublicPin: true,
    connections: 1,
    hedgeOpenAfterMs: 50,
    timers,
    observeConnection: async () => {
      const attempt = ++opens;
      if (attempt === 1) await stalled.promise;
      return {
        client: real.client,
        sqlClient: stubClient(() => closed.push(`attempt-${String(attempt)}`)),
      };
    },
  });

  await yieldMicrotasks();
  expect(opens).toBe(1);

  clock.set(1_050);
  const { sqlClient } = await opening;
  expect(opens).toBe(2);
  expect(clock.nextDueAt()).toBeNull();

  const disconnecting = sqlClient.disconnect();
  await yieldMicrotasks();
  expect(closed).toEqual(['attempt-2']);

  stalled.resolve();
  await disconnecting;
  expect(closed).toEqual(['attempt-2', 'attempt-1']);
  await real.client.end();
});

test('hedged single-connection open retries immediately on a transient connect failure and stays at 1 open when warm', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  let warmOpens = 0;
  const warm = await openPgClientWithReadLanes({
    connectionString: pg.url,
    dbScope,
    skipDefaultPublicPin: true,
    connections: 1,
    hedgeOpenAfterMs: 50,
    timers,
    observeConnection: (open) => {
      warmOpens += 1;
      return open();
    },
  });
  expect(warmOpens).toBe(1);
  expect(clock.nextDueAt()).toBeNull();
  await warm.sqlClient.disconnect();

  let flakyOpens = 0;
  const recovered = await openPgClientWithReadLanes({
    connectionString: pg.url,
    dbScope,
    skipDefaultPublicPin: true,
    connections: 1,
    hedgeOpenAfterMs: 50,
    timers,
    observeConnection: (open) => {
      flakyOpens += 1;
      if (flakyOpens === 1) return Promise.reject(new Error('socket closed'));
      return open();
    },
  });
  expect(flakyOpens).toBe(2);
  expect(clock.nextDueAt()).toBeNull();
  await recovered.sqlClient.disconnect();

  let brokenOpens = 0;
  await expect(
    openPgClientWithReadLanes({
      connectionString: pg.url,
      dbScope,
      skipDefaultPublicPin: true,
      connections: 1,
      hedgeOpenAfterMs: 50,
      timers,
      observeConnection: () => {
        brokenOpens += 1;
        return Promise.reject(new Error(`broken-${String(brokenOpens)}`));
      },
    })
  ).rejects.toThrow('broken-2');
  expect(brokenOpens).toBe(2);
});

test('hedged multi-lane open promotes the fastest lane to primary without extra opens and disconnects ready lanes immediately', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  const real = await openPgClient({
    connectionString: pg.url,
    dbScope,
    skipDefaultPublicPin: true,
  });
  const stalledPrimary = Promise.withResolvers<void>();
  const closed: string[] = [];
  let opens = 0;

  const opening = openPgClientWithReadLanes({
    connectionString: pg.url,
    dbScope,
    skipDefaultPublicPin: true,
    connections: 3,
    expectedReads: 30,
    hedgeOpenAfterMs: 50,
    timers,
    observeConnection: async () => {
      const attempt = ++opens;
      if (attempt === 1) await stalledPrimary.promise;
      return {
        client: real.client,
        sqlClient: stubClient(() => closed.push(`lane-${String(attempt)}`)),
      };
    },
  });

  const { sqlClient } = await opening;
  expect(opens).toBe(3);
  expect(clock.nextDueAt()).toBeNull();

  const disconnecting = sqlClient.disconnect();
  await yieldMicrotasks();
  expect(closed.sort()).toEqual(['lane-2', 'lane-3']);

  stalledPrimary.resolve();
  await disconnecting;
  expect(closed.sort()).toEqual(['lane-1', 'lane-2', 'lane-3']);
  await real.client.end();
});

test('hedged multi-lane open launches one fallback when all initial lanes stall past 50 ms and closes the surplus lane', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  const real = await openPgClient({
    connectionString: pg.url,
    dbScope,
    skipDefaultPublicPin: true,
  });
  const gates = [
    Promise.withResolvers<void>(),
    Promise.withResolvers<void>(),
  ] as const;
  const closed: string[] = [];
  let opens = 0;

  const opening = openPgClientWithReadLanes({
    connectionString: pg.url,
    dbScope,
    skipDefaultPublicPin: true,
    connections: 2,
    expectedReads: 1,
    hedgeOpenAfterMs: 50,
    timers,
    observeConnection: async () => {
      const attempt = ++opens;
      const gate = gates[attempt - 1];
      if (gate !== undefined) await gate.promise;
      return {
        client: real.client,
        sqlClient: stubClient(() => closed.push(`conn-${String(attempt)}`)),
      };
    },
  });

  await yieldMicrotasks();
  expect(opens).toBe(2);

  clock.set(1_050);
  const { sqlClient } = await opening;
  expect(opens).toBe(3);

  gates[0].resolve();
  gates[1].resolve();
  await yieldMicrotasks();
  expect(closed).toEqual(['conn-2']);

  await sqlClient.disconnect();
  expect(closed.sort()).toEqual(['conn-1', 'conn-2', 'conn-3']);
  await real.client.end();
});
