import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import { present } from '@platform/assert-shared/present';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { BrowserTelemetry } from '@platform/observability-client/browser';
import { createBrowserTelemetry } from '@platform/observability-client/browser';
import { ATTR } from '@platform/observability-shared/attributes';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { noStorageError } from '@platform/sql-client-sqlite-web-client/no-storage-error';
import { openMainSqlClient } from '@product/app-env-client/open-main-sql-client';

type FinishedSpan = {
  readonly name: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly status: { readonly code: number; readonly message?: string };
  readonly events: readonly { readonly name: string }[];
};

const finished: FinishedSpan[] = [];
const active = new Set<string>();
const exporter = {
  export(
    spans: readonly FinishedSpan[],
    done: (result: { code: number }) => void
  ) {
    finished.push(...spans);
    done({ code: 0 });
  },
  shutdown: () => Promise.resolve(),
  forceFlush: () => Promise.resolve(),
};

function startTelemetry(): BrowserTelemetry {
  return createBrowserTelemetry({
    serviceName: 'open-main-sql-client',
    serviceVersion: '1',
    environment: 'test',
    buildSha: 'abc',
    registerGlobal: true,
    exporter,
    instrumentFetch: false,
    spanProcessors: [
      {
        onStart: (span) => {
          active.add(span.name);
        },
        onEnd: (span) => {
          active.delete(span.name);
        },
        forceFlush: () => Promise.resolve(),
        shutdown: () => Promise.resolve(),
      },
    ],
  });
}

function telemetryRuntime() {
  let current: BrowserTelemetry | undefined;
  return {
    start: () => {
      current = startTelemetry();
    },
    current: () => present(current, 'browser telemetry runtime'),
  };
}

const runtime = telemetryRuntime();

beforeAll(() => {
  runtime.start();
});

// regression: local-database-startup-missing-awaited-spans
test('database connection is traced while the worker connection is pending', async () => {
  const connection = Promise.withResolvers<void>();
  const client = SqlClientImplEmulatesSqlite.open();
  const logger = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    child: () => logger,
  };
  const pending = openMainSqlClient(
    'delayed-worker',
    TIMERS,
    logger,
    () =>
      new Proxy(client, {
        get(target, property) {
          if (property === 'connect') return () => connection.promise;
          return Reflect.get(target, property, target);
        },
      })
  );
  expect(active.has('db.connect')).toBe(true);
  connection.resolve();
  const opened = await pending;
  expect(active.has('db.connect')).toBe(false);
  await opened.disconnect();
});

afterAll(async () => {
  await runtime.current().shutdown();
  trace.disable();
});

const TIMERS = {
  setTimeout: () => 0,
  clearTimeout: () => undefined,
  setInterval: () => 0,
  clearInterval: () => undefined,
};

beforeEach(async () => {
  await runtime.current().forceFlush();
  finished.length = 0;
});

test('a failed durable open is reported with its cause', async () => {
  const warnings: string[] = [];
  const logger = {
    debug: () => undefined,
    info: () => undefined,
    warn: (message: string) => warnings.push(message),
    error: () => undefined,
    child: () => logger,
  };

  await expect(openMainSqlClient('user-1', TIMERS, logger)).rejects.toThrow();
  await runtime.current().forceFlush();
  const opens = finished.filter((span) => span.name === 'db.open');
  expect(opens).toHaveLength(1);
  expect(opens[0]?.attributes[ATTR.DB_SYSTEM_NAME]).toBe('sqlite.opfs');
  expect(opens[0]?.status.code).toBe(SpanStatusCode.ERROR);
  expect(opens[0]?.status.message).toContain('local SQLite unavailable');
  expect(opens[0]?.events.map((event) => event.name)).toContain('exception');
  expect(warnings).toHaveLength(0);
});

test('a private window, which has no durable database, is not counted as a failed open', async () => {
  const connect = () => Promise.reject(noStorageError());
  const client = Object.assign(SqlClientImplEmulatesSqlite.open(), { connect });
  await expect(
    openMainSqlClient('private', TIMERS, createNoopLogger(), () => client)
  ).rejects.toThrow('keeps no files');
  await runtime.current().forceFlush();
  expect(finished.filter((span) => span.name === 'db.open')).toEqual([]);
});
