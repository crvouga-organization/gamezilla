import { describe, expect, test } from 'bun:test';
import type { ReadinessBody } from '@libs/app-root-server-ts/health-route';
import {
  createHealthApp,
  probePubSub,
  READINESS_CHECK_TIMEOUT_MS,
  readiness,
} from '@libs/app-root-server-ts/health-route';
import { readinessWithDatabase } from '@libs/app-root-server-ts/readiness';
import type { ApiHonoEnv } from '@libs/auth-shared-ts/api-hono-env';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import { isPlainRecord } from '@pkgs/message-shared-ts/message';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import fc from 'fast-check';
import { Hono } from 'hono';

type DbCase =
  | { readonly kind: 'ok'; readonly delayMs: number }
  | { readonly kind: 'no-row' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'hang' };

const dbCase: fc.Arbitrary<DbCase> = fc.oneof(
  fc.record({
    kind: fc.constant('ok' as const),
    delayMs: fc.integer({ min: 0, max: READINESS_CHECK_TIMEOUT_MS - 1 }),
  }),
  fc.constant({ kind: 'no-row' as const }),
  fc.record({
    kind: fc.constant('error' as const),
    message: fc.string({ minLength: 1, maxLength: 40 }),
  }),
  fc.constant({ kind: 'hang' as const })
);

const MAX_TIMER_STEPS = 16;

function isReadinessBody(value: unknown): value is ReadinessBody {
  return (
    isPlainRecord(value) &&
    typeof value['status'] === 'string' &&
    isPlainRecord(value['checks'])
  );
}

function scriptedSqlClient(
  real: SqlClient,
  db: DbCase,
  timers: Timers
): SqlClient {
  const query = <T extends Record<string, unknown>>(
    statement: Sql<T>
  ): Promise<T[]> => {
    if (db.kind === 'hang') return new Promise<never>(() => undefined);
    if (db.kind === 'error') return Promise.reject(new Error(db.message));
    if (db.kind === 'no-row') return Promise.resolve([]);
    const delayMs = db.delayMs;
    return new Promise((resolve, reject) => {
      timers.setTimeout(() => {
        real.query(statement).then(resolve, reject);
      }, delayMs);
    });
  };
  return {
    connect: () => real.connect(),
    disconnect: () => real.disconnect(),
    query,
    run: (statement) => real.run(statement),
    transaction: (fn) => real.transaction(fn),
    prepare: (statement) => real.prepare(statement),
  };
}

async function probe(db: DbCase): Promise<{
  readonly res: Response;
  readonly body: ReadinessBody;
}> {
  const { clock, timers } = createHarnessClock({ startMs: 1_767_225_600_000 });
  const real = SqlClientImplBunSqlite.open(':memory:');
  await real.connect();
  try {
    const sqlClient = scriptedSqlClient(real, db, timers);
    const app = new Hono<ApiHonoEnv>()
      .use('*', async (c, next) => {
        c.set('sqlClient', sqlClient);
        await next();
      })
      .route('/', createHealthApp({ clock, timers }));

    let settled: Response | null = null;
    const isSettled = () => settled !== null;
    const pending = Promise.resolve(app.request('/health/ready')).then(
      (res) => {
        settled = res;
        return res;
      }
    );
    for (let step = 0; step < MAX_TIMER_STEPS && !isSettled(); step += 1) {
      for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
      if (isSettled()) break;
      const nextDue = clock.nextDueAt();
      if (nextDue === null) break;
      clock.set(nextDue);
    }
    const res = await pending;
    const json: unknown = await res.clone().json();
    if (!isReadinessBody(json))
      throw new Error('readiness response is not a health document');
    return { res, body: json };
  } finally {
    await real.disconnect();
  }
}

describe('GET /health/ready', () => {
  test('ready iff Postgres answers SELECT 1 before the deadline', async () => {
    await assertProperty(
      'readiness verdict',
      fc.asyncProperty(dbCase, async (db) => {
        const { res, body } = await probe(db);
        const check = body.checks['postgres:responseTime']?.[0];
        const healthy = db.kind === 'ok';

        expect(res.status).toBe(healthy ? 200 : 503);
        expect(res.headers.get('content-type')).toBe('application/health+json');
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(body.status).toBe(healthy ? 'pass' : 'fail');
        expect(check?.status).toBe(body.status);
        expect(check?.observedUnit).toBe('ms');
        if (db.kind === 'ok') {
          expect(check?.observedValue).toBeGreaterThanOrEqual(db.delayMs);
          expect(check?.output).toBeUndefined();
        } else {
          expect(check?.output ?? '').not.toBe('');
          if (db.kind === 'error')
            expect(check?.output).toBe('postgres query failed');
        }
        if (db.kind === 'hang') {
          expect(check?.observedValue).toBeGreaterThanOrEqual(
            READINESS_CHECK_TIMEOUT_MS
          );
        }
      })
    );
  });

  test('liveness answers without a database', async () => {
    const { clock, timers } = createHarnessClock();
    const app = new Hono<ApiHonoEnv>().route(
      '/',
      createHealthApp({ clock, timers })
    );
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });
});

describe('PubSub readiness probe', () => {
  test('reports pass when pubsub publish succeeds and fail when it rejects', async () => {
    const db = SqlClientImplBunSqlite.open(':memory:');
    await db.connect();
    try {
      const { clock, timers } = createHarnessClock({ startMs: 1_000_000 });
      const healthyPubSub = {
        publish: () => Promise.resolve(undefined),
        subscribe: () => () => undefined,
        status: () => 'connected' as const,
        onStatus: () => () => undefined,
        close: () => undefined,
      };
      const okCheck = await probePubSub({ clock, timers }, healthyPubSub);
      expect(okCheck.status).toBe('pass');
      const okReady = await readiness(
        { clock, timers, pubsub: healthyPubSub },
        db
      );
      expect(okReady.status).toBe('pass');
      expect(okReady.checks['pubsub:responseTime']?.[0]?.status).toBe('pass');

      const brokenPubSub = {
        ...healthyPubSub,
        publish: () => Promise.reject(new Error('broker offline')),
      };
      const badReady = await readiness(
        { clock, timers, pubsub: brokenPubSub },
        db
      );
      expect(badReady.status).toBe('fail');
      expect(badReady.checks['pubsub:responseTime']?.[0]?.output).toBe(
        'pubsub publish failed'
      );
      expect(JSON.stringify(badReady)).not.toContain('broker offline');
      expect(badReady.checks['pubsub:responseTime']?.[0]?.status).toBe('fail');
    } finally {
      await db.disconnect();
    }
  });
});

describe('readinessWithDatabase', () => {
  test('releases late-opening connections after a deadline timeout', async () => {
    const { clock, timers } = createHarnessClock({ startMs: 1_000_000 });
    const db = SqlClientImplBunSqlite.open(':memory:');
    await db.connect();
    let released = 0;
    const lateOpen = Promise.withResolvers<{
      readonly db: SqlClient;
      readonly release: () => void;
    }>();
    try {
      const pending = readinessWithDatabase(
        { clock, timers },
        () => lateOpen.promise
      );
      await Promise.resolve();
      const nextDue = clock.nextDueAt();
      if (nextDue !== null) clock.set(nextDue);
      const body = await pending;
      expect(body.status).toBe('fail');
      expect(body.checks['postgres:responseTime']?.[0]?.output).toContain(
        'timed out'
      );
      expect(released).toBe(0);
      lateOpen.resolve({
        db,
        release: () => {
          released += 1;
        },
      });
      await Promise.resolve();
      await Promise.resolve();
      expect(released).toBe(1);
    } finally {
      await db.disconnect();
    }
  });
});
