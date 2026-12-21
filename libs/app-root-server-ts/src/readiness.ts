import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { PUBSUB_HEALTH_TOPIC } from './pubsub-health-topic';

export const READINESS_CHECK_TIMEOUT_MS = 3_000;

export const READINESS_HEDGE_AFTER_MS = 150;

export const HEALTH_HEADERS = {
  'content-type': 'application/health+json',
  'cache-control': 'no-store',
} as const;

export type HealthStatus = 'pass' | 'fail';

export type HealthCheckResult = {
  readonly componentType: 'datastore' | 'component';
  readonly observedValue: number;
  readonly observedUnit: 'ms';
  readonly status: HealthStatus;
  readonly time: string;
  readonly output?: string;
};

export type ReadinessBody = {
  readonly status: HealthStatus;
  readonly checks: Readonly<Record<string, readonly HealthCheckResult[]>>;
};

export type HealthAppDeps = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly pubsub?: PubSub | null;
};

export type ReadinessDatabaseHandle = {
  readonly db: SqlClient;
  readonly release: () => void;
};

class ReadinessTimeout extends Error {}

function failureOutput(error: unknown, fallback: string): string {
  return error instanceof ReadinessTimeout ? error.message : fallback;
}

async function withDeadline<T>(
  timers: Timers,
  work: Promise<T>,
  label: string
): Promise<T> {
  let timer: ReturnType<Timers['setTimeout']> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = timers.setTimeout(
      () =>
        reject(
          new ReadinessTimeout(
            `${label} timed out after ${String(READINESS_CHECK_TIMEOUT_MS)}ms`
          )
        ),
      READINESS_CHECK_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    if (timer !== undefined) timers.clearTimeout(timer);
  }
}

export async function probePostgres(
  deps: HealthAppDeps,
  db: SqlClient
): Promise<HealthCheckResult> {
  const started = deps.clock.now();
  let status: HealthStatus = 'pass';
  let output: string | undefined;
  try {
    const rows = await withDeadline(
      deps.timers,
      db.query(sql<{ ok: number }>`SELECT 1 AS ok`),
      'postgres'
    );
    if (Number(rows[0]?.ok) !== 1) {
      status = 'fail';
      output = 'SELECT 1 returned no row';
    }
  } catch (error) {
    status = 'fail';
    output = failureOutput(error, 'postgres query failed');
  }
  const finished = deps.clock.now();
  return {
    componentType: 'datastore',
    observedValue: finished - started,
    observedUnit: 'ms',
    status,
    time: new Date(finished).toISOString(),
    ...(output === undefined ? {} : { output }),
  };
}

export async function probePubSub(
  deps: Pick<HealthAppDeps, 'clock' | 'timers'>,
  pubsub: PubSub
): Promise<HealthCheckResult> {
  const started = deps.clock.now();
  let status: HealthStatus = 'pass';
  let output: string | undefined;
  try {
    await withDeadline(
      deps.timers,
      pubsub.publish(PUBSUB_HEALTH_TOPIC, { ok: true }),
      'pubsub'
    );
  } catch (error) {
    status = 'fail';
    output = failureOutput(error, 'pubsub publish failed');
  }
  const finished = deps.clock.now();
  return {
    componentType: 'component',
    observedValue: finished - started,
    observedUnit: 'ms',
    status,
    time: new Date(finished).toISOString(),
    ...(output === undefined ? {} : { output }),
  };
}

function buildReadinessBody(
  postgres: HealthCheckResult,
  hub: HealthCheckResult | undefined
): ReadinessBody {
  const checks: Record<string, readonly HealthCheckResult[]> = {
    'postgres:responseTime': [postgres],
    ...(hub === undefined ? {} : { 'pubsub:responseTime': [hub] }),
  };
  const failed = Object.values(checks)
    .flat()
    .some((check) => check.status === 'fail');
  return { status: failed ? 'fail' : 'pass', checks };
}

export async function readiness(
  deps: HealthAppDeps,
  db: SqlClient
): Promise<ReadinessBody> {
  const pubsub = deps.pubsub;
  const [postgres, hub] = await Promise.all([
    probePostgres(deps, db),
    pubsub === undefined || pubsub === null
      ? Promise.resolve(undefined)
      : probePubSub(deps, pubsub),
  ]);
  return buildReadinessBody(postgres, hub);
}

type OpenDatabase = () => Promise<ReadinessDatabaseHandle>;

function launchOpen(
  openDb: OpenDatabase,
  onOpened: (opened: ReadinessDatabaseHandle) => void,
  onFailed: (error: unknown) => void
): void {
  openDb().then(onOpened, onFailed);
}

export function openHedged(
  deps: Pick<HealthAppDeps, 'timers'>,
  openDb: OpenDatabase
): Promise<ReadinessDatabaseHandle> {
  return new Promise<ReadinessDatabaseHandle>((resolve, reject) => {
    const race = { settled: false, started: 0, failures: 0 };
    let hedge: unknown;
    const onOpened = (opened: ReadinessDatabaseHandle): void => {
      if (race.settled) {
        opened.release();
        return;
      }
      race.settled = true;
      deps.timers.clearTimeout(hedge);
      resolve(opened);
    };
    const rejectWhenAllFailed = (error: unknown): void => {
      race.failures += 1;
      if (race.settled || race.failures < race.started) return;
      race.settled = true;
      reject(error);
    };
    const startSecond = (): void => {
      race.started = 2;
      launchOpen(openDb, onOpened, rejectWhenAllFailed);
    };
    const onFirstFailed = (error: unknown): void => {
      if (race.settled || race.started >= 2) {
        rejectWhenAllFailed(error);
        return;
      }
      race.failures += 1;
      deps.timers.clearTimeout(hedge);
      startSecond();
    };
    race.started = 1;
    launchOpen(openDb, onOpened, onFirstFailed);
    hedge = deps.timers.setTimeout(() => {
      if (!race.settled && race.started < 2) startSecond();
    }, READINESS_HEDGE_AFTER_MS);
  });
}

async function probePostgresFromOpener(
  deps: HealthAppDeps,
  openDb: () => Promise<ReadinessDatabaseHandle>
): Promise<HealthCheckResult> {
  const started = deps.clock.now();
  let timedOut = false;
  const opening = openHedged(deps, openDb).then((opened) => {
    if (timedOut) opened.release();
    return opened;
  });
  let handle: ReadinessDatabaseHandle;
  try {
    handle = await withDeadline(deps.timers, opening, 'postgres');
  } catch (error) {
    timedOut = true;
    void opening.catch(() => undefined);
    const finished = deps.clock.now();
    return {
      componentType: 'datastore',
      observedValue: finished - started,
      observedUnit: 'ms',
      status: 'fail',
      time: new Date(finished).toISOString(),
      output: failureOutput(error, 'postgres connection failed'),
    };
  }
  try {
    return await probePostgres(deps, handle.db);
  } finally {
    handle.release();
  }
}

export async function readinessWithDatabase(
  deps: HealthAppDeps,
  openDb: () => Promise<ReadinessDatabaseHandle>
): Promise<ReadinessBody> {
  const pubsub = deps.pubsub;
  const [postgres, hub] = await Promise.all([
    probePostgresFromOpener(deps, openDb),
    pubsub === undefined || pubsub === null
      ? Promise.resolve(undefined)
      : probePubSub(deps, pubsub),
  ]);
  return buildReadinessBody(postgres, hub);
}
