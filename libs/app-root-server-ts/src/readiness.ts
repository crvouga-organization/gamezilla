import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { PUBSUB_HEALTH_TOPIC } from './pubsub-health-topic';

export const READINESS_CHECK_TIMEOUT_MS = 3_000;

export const READINESS_HEDGE_AFTER_MS = 50;

export const READINESS_PUBSUB_HEDGE_AFTER_MS = 100;

export const HEALTH_HEADERS = {
  'content-type': 'application/health+json',
  'cache-control': 'no-store',
} as const;

type HealthStatus = 'pass' | 'fail';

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

class ReadinessFailure extends Error {}

function failureOutput(error: unknown, fallback: string): string {
  return error instanceof ReadinessFailure ? error.message : fallback;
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
          new ReadinessFailure(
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

async function probePostgres(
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
  const hedged = runHedged(deps.timers, READINESS_PUBSUB_HEDGE_AFTER_MS, () =>
    pubsub.publish(PUBSUB_HEALTH_TOPIC, { ok: true })
  );
  void hedged.promise.catch(() => undefined);
  try {
    await withDeadline(deps.timers, hedged.promise, 'pubsub');
  } catch (error) {
    hedged.cancel();
    status = 'fail';
    output = failureOutput(error, 'pubsub publish failed');
  } finally {
    hedged.cancel();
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

export type ReadinessDatabaseOptions = {
  readonly prepareDb?: () => Promise<unknown>;
};

const MAX_HEDGE_ATTEMPTS = 3;
const MAX_HEDGE_CONCURRENT = 2;
const MAX_HEDGE_FAILURES = 2;

type HedgeHandle<T> = {
  readonly promise: Promise<T>;
  readonly cancel: () => void;
};

type HedgeState = {
  settled: boolean;
  started: number;
  inFlight: number;
  failures: number;
  timer: ReturnType<Timers['setTimeout']> | undefined;
};

type HedgeControls<T> = {
  readonly timers: Timers;
  readonly hedgeAfterMs: number;
  readonly attempt: (isSettled: () => boolean) => Promise<T>;
  readonly state: HedgeState;
  readonly onSucceeded: (value: T) => void;
  readonly reject: (error: unknown) => void;
  readonly clearTimer: () => void;
};

function clearHedgeTimer(timers: Timers, state: HedgeState): void {
  if (state.timer === undefined) return;
  timers.clearTimeout(state.timer);
  state.timer = undefined;
}

function finishTerminalFailure<T>(ctx: HedgeControls<T>, error: unknown): void {
  ctx.state.inFlight -= 1;
  ctx.state.failures += 1;
  if (ctx.state.settled || ctx.state.inFlight > 0) return;
  ctx.clearTimer();
  ctx.state.settled = true;
  ctx.reject(error);
}

function launchThird<T>(ctx: HedgeControls<T>): void {
  if (ctx.state.settled || ctx.state.started >= MAX_HEDGE_ATTEMPTS) return;
  ctx.clearTimer();
  ctx.state.started = MAX_HEDGE_ATTEMPTS;
  ctx.state.inFlight += 1;
  ctx
    .attempt(() => ctx.state.settled)
    .then(ctx.onSucceeded, (error: unknown) =>
      finishTerminalFailure(ctx, error)
    );
}

function scheduleThird<T>(ctx: HedgeControls<T>): void {
  if (
    ctx.state.settled ||
    ctx.state.started >= MAX_HEDGE_ATTEMPTS ||
    ctx.state.timer !== undefined
  ) {
    return;
  }
  ctx.state.timer = ctx.timers.setTimeout(() => {
    ctx.state.timer = undefined;
    if (
      !ctx.state.settled &&
      ctx.state.started < MAX_HEDGE_ATTEMPTS &&
      ctx.state.inFlight < MAX_HEDGE_CONCURRENT
    ) {
      launchThird(ctx);
    }
  }, ctx.hedgeAfterMs);
}

function launchSecond<T>(ctx: HedgeControls<T>): void {
  if (ctx.state.settled || ctx.state.started >= 2) return;
  ctx.clearTimer();
  ctx.state.started = 2;
  ctx.state.inFlight += 1;
  const onSecondFailed = (error: unknown): void => {
    ctx.state.inFlight -= 1;
    ctx.state.failures += 1;
    if (ctx.state.settled) return;
    if (ctx.state.inFlight > 0 && ctx.state.failures < MAX_HEDGE_FAILURES) {
      launchThird(ctx);
      return;
    }
    if (ctx.state.inFlight === 0) {
      ctx.clearTimer();
      ctx.state.settled = true;
      ctx.reject(error);
    }
  };
  ctx.attempt(() => ctx.state.settled).then(ctx.onSucceeded, onSecondFailed);
}

function launchFirst<T>(ctx: HedgeControls<T>): void {
  ctx.state.started = 1;
  ctx.state.inFlight = 1;
  const onFirstFailed = (error: unknown): void => {
    ctx.state.inFlight -= 1;
    ctx.state.failures += 1;
    if (ctx.state.settled) return;
    if (ctx.state.started < 2) {
      launchSecond(ctx);
      scheduleThird(ctx);
      return;
    }
    if (
      ctx.state.inFlight > 0 &&
      ctx.state.failures < MAX_HEDGE_FAILURES &&
      ctx.state.started < MAX_HEDGE_ATTEMPTS
    ) {
      scheduleThird(ctx);
      return;
    }
    if (ctx.state.inFlight === 0) {
      ctx.clearTimer();
      ctx.state.settled = true;
      ctx.reject(error);
    }
  };
  ctx.attempt(() => ctx.state.settled).then(ctx.onSucceeded, onFirstFailed);
  ctx.state.timer = ctx.timers.setTimeout(() => {
    ctx.state.timer = undefined;
    if (!ctx.state.settled && ctx.state.started < 2) launchSecond(ctx);
  }, ctx.hedgeAfterMs);
}

function runHedged<T>(
  timers: Timers,
  hedgeAfterMs: number,
  attempt: (isSettled: () => boolean) => Promise<T>
): HedgeHandle<T> {
  const state: HedgeState = {
    settled: false,
    started: 0,
    inFlight: 0,
    failures: 0,
    timer: undefined,
  };
  const clearTimer = (): void => clearHedgeTimer(timers, state);
  const cancel = (): void => {
    state.settled = true;
    clearTimer();
  };
  const promise = new Promise<T>((resolve, reject) => {
    const onSucceeded = (value: T): void => {
      if (state.settled) return;
      cancel();
      resolve(value);
    };
    launchFirst({
      timers,
      hedgeAfterMs,
      attempt,
      state,
      onSucceeded,
      reject,
      clearTimer,
    });
  });
  return { promise, cancel };
}

async function probePostgresAttempt(
  openDb: OpenDatabase,
  isSettled: () => boolean
): Promise<void> {
  let handle: ReadinessDatabaseHandle;
  try {
    handle = await openDb();
  } catch {
    throw new ReadinessFailure('postgres connection failed');
  }
  try {
    if (isSettled()) return;
    const rows = await handle.db.query(sql<{ ok: number }>`SELECT 1 AS ok`);
    if (Number(rows[0]?.ok) !== 1) {
      throw new ReadinessFailure('SELECT 1 returned no row');
    }
  } catch (error) {
    if (error instanceof ReadinessFailure) throw error;
    throw new ReadinessFailure('postgres query failed');
  } finally {
    handle.release();
  }
}

async function prepareReadinessDb(
  prepareDb: (() => Promise<unknown>) | undefined
): Promise<void> {
  if (prepareDb === undefined) return;
  try {
    await prepareDb();
  } catch {
    throw new ReadinessFailure('postgres connection failed');
  }
}

async function probePostgresFromOpener(
  deps: HealthAppDeps,
  openDb: OpenDatabase,
  prepareDb?: () => Promise<unknown>
): Promise<HealthCheckResult> {
  const started = deps.clock.now();
  let timedOut = false;
  let cancelHedge: (() => void) | undefined;
  let status: HealthStatus = 'pass';
  let output: string | undefined;
  const run = async (): Promise<void> => {
    await prepareReadinessDb(prepareDb);
    if (timedOut) return;
    const hedged = runHedged(deps.timers, READINESS_HEDGE_AFTER_MS, (settled) =>
      probePostgresAttempt(openDb, () => timedOut || settled())
    );
    cancelHedge = hedged.cancel;
    await hedged.promise;
  };
  const probed = run();
  void probed.catch(() => undefined);
  try {
    await withDeadline(deps.timers, probed, 'postgres');
  } catch (error) {
    timedOut = true;
    cancelHedge?.();
    status = 'fail';
    output = failureOutput(error, 'postgres connection failed');
  } finally {
    cancelHedge?.();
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

export async function readinessWithDatabase(
  deps: HealthAppDeps,
  openDb: () => Promise<ReadinessDatabaseHandle>,
  options?: ReadinessDatabaseOptions
): Promise<ReadinessBody> {
  const pubsub = deps.pubsub;
  const [postgres, hub] = await Promise.all([
    probePostgresFromOpener(deps, openDb, options?.prepareDb),
    pubsub === undefined || pubsub === null
      ? Promise.resolve(undefined)
      : probePubSub(deps, pubsub),
  ]);
  return buildReadinessBody(postgres, hub);
}
