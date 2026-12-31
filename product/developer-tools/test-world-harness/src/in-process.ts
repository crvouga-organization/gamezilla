import type { Clock } from '@platform/clock-shared/types';
import { wallClock } from '@platform/clock-shared/wall';
import type {
  Ports,
  Runtime,
  Session,
} from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import type { MultiAppSolidDomSession } from '@platform/ui-testing-solid-dom-client/multi-app-solid-dom-session';
import { createSignal } from 'solid-js';
import type { HarnessComposition } from './composition';
import { letPagesDraw, showWindow } from './harness-frame-port';
import { loadSolidDomSessionFactory } from './in-process-dom';
import { compositionMigratePostgres } from './migrate-composition';
import type { ProductExtra } from './ports';
import { HARNESS_START_MS } from './ports';
import { sessionSeed } from './session-defaults';
import {
  openFreshHarnessServerSql,
  openHarnessServerSqlFromSeedBytes,
} from './sql';
import type { HarnessSql } from './sql-types';
import { createSerializedRunFor } from './wait-pump';

// @io-wall-ok environment

export type InProcessRuntimeOptions = {
  readonly composition: HarnessComposition;
  readonly withDom?: boolean;
  readonly startTime?: number;
  readonly serverSql?: HarnessSql;
  readonly skipSeed?: boolean;
};

function defaultWithDom(): boolean {
  if (typeof process === 'undefined') return false;
  return (
    process.env['HARNESS_WITH_DOM'] === '1' || process.env['BUN_TEST'] === '1'
  );
}

async function openSeededServerSql(
  composition: HarnessComposition,
  clock: Clock
): Promise<HarnessSql> {
  const { ensureHarnessEmulatesPostgresSeed } = await import(
    './boot-harness-emulates-postgres'
  );
  return openHarnessServerSqlFromSeedBytes(
    'harness_server',
    clock,
    (await ensureHarnessEmulatesPostgresSeed(composition)).seedBytes
  );
}

async function openMigratedFreshServerSql(
  composition: HarnessComposition,
  clock: Clock,
  seed: bigint
): Promise<HarnessSql> {
  const serverSql = await openFreshHarnessServerSql(
    'harness_server',
    clock,
    seed
  );
  const pool = serverSql.pool;
  if (pool !== undefined) {
    await compositionMigratePostgres(composition)({
      sqlClient: serverSql.sqlClient,
      pool,
      now: clock.now,
    });
  }
  return serverSql;
}

async function openInProcessServerSql(
  opts: InProcessRuntimeOptions,
  skipSeed: boolean,
  session: Session
): Promise<HarnessSql> {
  if (opts.serverSql !== undefined) return opts.serverSql;
  return skipSeed
    ? openMigratedFreshServerSql(
        opts.composition,
        session.ports.clock,
        sessionSeed(session)
      )
    : openSeededServerSql(opts.composition, session.ports.clock);
}

async function openDevices(withDom: boolean, nudge: () => void) {
  const [focusedActor, setFocusedActor] = createSignal<string>();
  if (!withDom) return { focusedActor };
  const createSession = await loadSolidDomSessionFactory();
  const session: MultiAppSolidDomSession = createSession({
    onActorFocus: (actorId) => {
      setFocusedActor(actorId);
      nudge();
    },
    onActorBlur: () => setFocusedActor(undefined),
  });
  return { focusedActor, session };
}

export function inProcessRuntime(
  opts: InProcessRuntimeOptions
): Runtime<Ports & ProductExtra> {
  const withDom = opts.withDom ?? defaultWithDom();
  const skipSeed = opts.skipSeed ?? !defaultWithDom();
  const startTime =
    opts.startTime ?? (skipSeed ? wallClock.now() : HARNESS_START_MS);
  let runFor: ((durationMs: number) => Promise<void>) | null = null;
  return virtualTimeRuntime({
    startTime,
    waitForIdle: async ({ scheduler }) => {
      if (runFor === null) {
        throw new Error('inProcessRuntime: waitForIdle before extras wired');
      }
      await runFor(0);
      await letPagesDraw(scheduler.underlying, runFor);
    },
    beforeAct: async ({ scheduler }) => {
      if (runFor !== null) await letPagesDraw(scheduler.underlying, runFor);
    },
    advanceTime: async (_session, ms) => {
      if (runFor === null) {
        throw new Error('inProcessRuntime: advanceTime before extras wired');
      }
      await runFor(ms);
    },
  }).with(async (session) => {
    const sql = await openInProcessServerSql(opts, skipSeed, session);
    const drainServerHttp: { current: () => Promise<void> } = {
      current: () => Promise.resolve(),
    };
    runFor = createSerializedRunFor(session.scheduler.underlying, {
      after: () => drainServerHttp.current(),
    });
    if (withDom)
      session.onDispose(
        showWindow(window, session.scheduler.underlying, session.ports.timers)
      );
    const devices = await openDevices(withDom, () => {
      void runFor?.(0).catch(() => undefined);
    });
    return {
      sql,
      ui: { kind: 'solid-dom' as const, ...devices, runFor },
      http: { kind: 'in-process' as const },
      drainServerHttp,
    };
  });
}
