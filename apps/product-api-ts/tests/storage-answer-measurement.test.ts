import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRequestDb } from '@libs/app-root-server-ts/open-request-db-postgres';
import { openRoundDb } from '@libs/app-root-server-ts/outbox-cron';
import { withRoundConnection } from '@libs/app-root-server-ts/round-connection';
import {
  type Attributes,
  createNoopMeter,
  type Meter,
  metrics,
} from '@opentelemetry/api';
import { installSyncPerformance } from '@pkgs/observability-root-shared-ts/metric-contract';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import sql from '@pkgs/sql-root-shared-ts/sql';

const OPEN_MS = 40;
const SLOW_STATEMENT_MS = 20;

const dbScope = createPostgresDbScope('public');

type Measured = {
  clockMs: number;
  outcomes: string[];
  uninstall: () => void;
};

const measured: Measured = {
  clockMs: 0,
  outcomes: [],
  uninstall: () => undefined,
};

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-storage-answers-')),
  onLog: (entry) => {
    if (entry.sql.includes('slow_answer'))
      measured.clockMs += SLOW_STATEMENT_MS;
  },
});

function recordStorageOutcomes(): void {
  const meter: Meter = {
    ...createNoopMeter(),
    createCounter: (name: string) => ({
      add: (_: number, attributes: Attributes = {}) => {
        if (name !== 'sync.work.target') return;
        if (attributes['app.sync.target'] !== 'database-fast') return;
        measured.outcomes.push(String(attributes['app.outcome']));
      },
    }),
  };
  metrics.setGlobalMeterProvider({ getMeter: () => meter });
}

beforeEach(() => {
  measured.clockMs = 0;
  measured.outcomes = [];
  recordStorageOutcomes();
  measured.uninstall = installSyncPerformance(() => measured.clockMs);
});

afterEach(() => {
  measured.uninstall();
  metrics.disable();
});

afterAll(async () => {
  await pg.stop();
});

function openTaking(openMs: number, connections = 1, url = pg.url) {
  let reading = 0;
  return openRequestDb(url, dbScope, {
    connections,
    now: () => {
      reading += openMs;
      return reading;
    },
  });
}

// regression: storage-judged-only-connection-handshakes
test('each read, write and commit is judged, not the connection handshake', async () => {
  const { sqlClient } = await openTaking(0);
  try {
    expect(measured.outcomes).toEqual([]);

    await sqlClient.run(sql`CREATE TABLE answers (id TEXT PRIMARY KEY)`);
    await sqlClient.query(sql<{ one: number }>`SELECT 1 AS one`);
    expect(measured.outcomes).toEqual(['good', 'good']);

    await sqlClient.query(
      sql<{ slow_answer: number }>`SELECT 1 AS slow_answer`
    );
    expect(measured.outcomes.slice(2)).toEqual(['bad']);

    await sqlClient.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO answers (id) VALUES ('a')`);
    });
    expect(measured.outcomes.slice(3)).toEqual(['good', 'good']);

    await expect(
      sqlClient.transaction(async (tx) => {
        return tx.run(sql`INSERT INTO answers (id) VALUES ('a')`);
      })
    ).rejects.toThrow();
    expect(measured.outcomes.slice(5)).toEqual(['bad']);
  } finally {
    await sqlClient.disconnect();
  }
});

test('a slow connection handshake is not charged to the first read or write', async () => {
  const { sqlClient } = await openTaking(OPEN_MS);
  try {
    await sqlClient.query(sql<{ one: number }>`SELECT 1 AS one`);
    await sqlClient.query(sql<{ one: number }>`SELECT 1 AS one`);
    await sqlClient.query(
      sql<{ slow_answer: number }>`SELECT 1 AS slow_answer`
    );
    expect(measured.outcomes).toEqual(['good', 'good', 'bad']);
  } finally {
    await sqlClient.disconnect();
  }
});

// regression: scheduled-round-reconnected-after-every-pause
test('a scheduled round is charged for no connection handshake before or after a wait', async () => {
  let reading = 0;
  const clock = {
    now: () => {
      reading += OPEN_MS;
      return reading;
    },
  };
  const readOne = sql<{ one: number }>`SELECT 1 AS one`;

  let statements = 0;
  await withRoundConnection(
    {
      open: () =>
        openRoundDb(pg.url, clock, () => {
          statements += 1;
        }),
      dbScope,
      now: () => measured.clockMs,
      wait: () => Promise.resolve(undefined),
    },
    async (db, pause) => {
      await db.query(readOne);
      expect(statements).toBe(1);
      await pause(15_000);
      expect(statements).toBe(1);
      await db.query(readOne);
      expect(statements).toBe(2);
      await db.transaction(async (tx) => {
        expect(statements).toBe(3);
        await tx.query(readOne);
        expect(statements).toBe(4);
      });
      expect(statements).toBe(5);
    }
  );

  expect(measured.outcomes).toEqual(['good', 'good', 'good', 'good']);
});

test('reads spread over several connections are each judged once', async () => {
  const { sqlClient } = await openTaking(0, 4);
  try {
    await Promise.all(
      Array.from({ length: 12 }, () =>
        sqlClient.query(sql<{ one: number }>`SELECT 1 AS one`)
      )
    );
    expect(measured.outcomes).toEqual(Array.from({ length: 12 }, () => 'good'));
  } finally {
    await sqlClient.disconnect();
  }
});

test('a connection that cannot open is a read or write that failed', async () => {
  const unused = await freePostgresPort();
  await expect(
    openTaking(0, 1, `postgres://postgres:postgres@127.0.0.1:${unused}/none`)
  ).rejects.toThrow();
  expect(measured.outcomes).toEqual(['bad']);
});
