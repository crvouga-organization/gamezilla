import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createNoopMeter,
  type Meter,
  type MetricAttributes,
  metrics,
  ProxyTracerProvider,
  type Span,
  type Tracer,
  type TracerProvider,
  trace,
} from '@opentelemetry/api';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { installSyncPerformance } from '@platform/observability-shared/metric-contract';
import { freePostgresPort } from '@platform/postgres-emulates-server/free-port';
import { startEmulatesPostgres } from '@platform/postgres-emulates-server/start';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import sql from '@platform/sql-shared/sql';
import { openRequestDb } from '@product/app-root-server/open-request-db-postgres';
import { openRoundDb } from '@product/app-root-server/outbox-cron';
import { withRoundConnection } from '@product/app-root-server/round-connection';

const OPEN_MS = 40;
const SLOW_STATEMENT_MS = 20;

const dbScope = createPostgresDbScope('public');

type Measured = {
  clockMs: number;
  outcomes: string[];
  sqlLogs: string[];
  uninstall: () => void;
};

const measured: Measured = {
  clockMs: 0,
  outcomes: [],
  sqlLogs: [],
  uninstall: () => undefined,
};

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-storage-answers-')),
  onLog: (entry) => {
    measured.sqlLogs.push(entry.sql);
    if (entry.sql.includes('slow_answer'))
      measured.clockMs += SLOW_STATEMENT_MS;
  },
});

function recordStorageOutcomes(): void {
  const meter: Meter = {
    ...createNoopMeter(),
    createCounter: (name: string) => ({
      add: (_: number, attributes: MetricAttributes = {}) => {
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
  measured.sqlLogs = [];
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
      sqlClient.transaction((tx) =>
        tx.run(sql`INSERT INTO answers (id) VALUES ('a')`)
      )
    ).rejects.toThrow();
    expect(measured.outcomes.slice(5)).toEqual(['bad']);
  } finally {
    await sqlClient.disconnect();
  }
});

test('opening a request connection sends no extra round-trip SQL before the first request query', async () => {
  const { sqlClient } = await openTaking(0);
  try {
    expect(measured.sqlLogs).toEqual([]);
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
      wait: async () => undefined,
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
    expect(measured.outcomes).toEqual(Array(12).fill('good'));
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

test('a hedged open that cannot connect records a single failed database outcome', async () => {
  const { timers } = createHarnessClock({ startMs: 0 });
  const unused = await freePostgresPort();
  await expect(
    openRequestDb(
      `postgres://postgres:postgres@127.0.0.1:${unused}/none`,
      dbScope,
      {
        connections: 1,
        hedgeOpenAfterMs: 50,
        timers,
        now: () => measured.clockMs,
      }
    )
  ).rejects.toThrow();
  expect(measured.outcomes).toEqual(['bad']);
});

function recordingTracer(events: string[]): Tracer {
  const noopSpan: Span = {
    spanContext: () => ({
      traceId: '00000000000000000000000000000000',
      spanId: '0000000000000000',
      traceFlags: 0,
    }),
    setAttribute: () => noopSpan,
    setAttributes: () => noopSpan,
    addEvent: () => noopSpan,
    addLink: () => noopSpan,
    addLinks: () => noopSpan,
    setStatus: () => noopSpan,
    updateName: () => noopSpan,
    end: () => undefined,
    isRecording: () => true,
    recordException: () => undefined,
  };
  function startActiveSpan<F extends (span: Span) => unknown>(
    name: string,
    fn: F
  ): ReturnType<F>;
  function startActiveSpan<F extends (span: Span) => unknown>(
    name: string,
    options: unknown,
    fn: F
  ): ReturnType<F>;
  function startActiveSpan<F extends (span: Span) => unknown>(
    name: string,
    options: unknown,
    context: unknown,
    fn: F
  ): ReturnType<F>;
  function startActiveSpan(
    name: string,
    a: unknown,
    b?: unknown,
    c?: unknown
  ): unknown {
    const fn = typeof c === 'function' ? c : typeof b === 'function' ? b : a;
    if (typeof fn !== 'function') throw new Error('expected span callback');
    events.push(`start:${name}`);
    const span: Span = {
      ...noopSpan,
      end: () => {
        events.push(`end:${name}`);
      },
    };
    return fn(span);
  }
  return { startSpan: () => noopSpan, startActiveSpan };
}

function currentTracerDelegate(): TracerProvider | undefined {
  const provider = trace.getTracerProvider();
  return provider instanceof ProxyTracerProvider
    ? provider.getDelegate()
    : undefined;
}

test('a scheduled round records db.open before db.query instead of charging connection setup to the first query span', async () => {
  const events: string[] = [];
  const tracer = recordingTracer(events);
  const previousDelegate = currentTracerDelegate();
  trace.disable();
  const noopDelegate = currentTracerDelegate();
  expect(trace.setGlobalTracerProvider({ getTracer: () => tracer })).toBe(true);
  try {
    await withRoundConnection(
      {
        open: (onStatement) =>
          openRoundDb(pg.url, { now: () => measured.clockMs }, onStatement),
        dbScope,
        now: () => measured.clockMs,
        wait: async () => undefined,
      },
      async (db) => {
        await db.query(sql<{ one: number }>`SELECT 1 AS one`);
      }
    );
  } finally {
    trace.disable();
    if (previousDelegate !== undefined && previousDelegate !== noopDelegate) {
      trace.setGlobalTracerProvider(previousDelegate);
    }
  }
  const openStart = events.indexOf('start:db.open');
  const openEnd = events.indexOf('end:db.open');
  const queryStart = events.indexOf('start:db.query');
  expect(openStart).toBeGreaterThanOrEqual(0);
  expect(openEnd).toBeGreaterThan(openStart);
  expect(queryStart).toBeGreaterThan(openEnd);
});
