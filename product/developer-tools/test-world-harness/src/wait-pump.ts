// @io-wall-ok scheduling

import { partsUnderWay } from '@platform/async-shared/deferred';
import { createLogger, type Logger } from '@platform/logger-shared/logger';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { WaitPump } from '@platform/ui-testing-shared/wait';

type UnderlyingScheduler = Session['scheduler']['underlying'];

const HARNESS_WAIT_STEP_MS = 500;

const SETTLE_STEP_LIMIT = 1_000_000;

const TURNS_WHILE_OTHERS_ARE_ON_THEIR_WAY = 4;

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 32; i += 1) await Promise.resolve();
}

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    const g = globalThis;
    if (typeof g.setImmediate === 'function') {
      g.setImmediate(resolve);
      return;
    }
    if (typeof MessageChannel !== 'undefined') {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        resolve();
      };
      port2.postMessage(null);
      return;
    }
    queueMicrotask(resolve);
  });
}

async function partsLoaded(): Promise<void> {
  let patience = TURNS_WHILE_OTHERS_ARE_ON_THEIR_WAY;
  for (let turn = 0; turn < SETTLE_STEP_LIMIT && patience > 0; turn += 1) {
    const { loading, onTheWay } = partsUnderWay();
    if (loading === 0) return;
    if (onTheWay > 0) patience -= 1;
    await yieldEventLoop();
  }
}

export function createSerializedRunFor(
  scheduler: UnderlyingScheduler,
  opts?: {
    readonly after?: () => Promise<void>;
  }
): (durationMs: number) => Promise<void> {
  let tail: Promise<void> = Promise.resolve();
  return (durationMs: number): Promise<void> => {
    const run = tail.then(async () => {
      const end = scheduler.clock.now() + Math.max(0, durationMs);
      await settleTick(scheduler, 0, opts?.after);
      await runUntilClock(scheduler, end, opts?.after);
    });
    tail = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };
}

async function runUntilClock(
  scheduler: UnderlyingScheduler,
  end: number,
  after: (() => Promise<void>) | undefined
): Promise<void> {
  for (let step = 0; step < SETTLE_STEP_LIMIT; step++) {
    if (scheduler.clock.now() >= end) return;
    const next = scheduler.nextDueAt() ?? end;
    const delta = Math.max(0, Math.min(next, end) - scheduler.clock.now());
    await settleTick(scheduler, delta, after);
  }
  throw new Error(
    `harness clock did not reach ${String(end)} within ${String(SETTLE_STEP_LIMIT)} steps`
  );
}

async function settleTick(
  scheduler: UnderlyingScheduler,
  durationMs: number,
  after: (() => Promise<void>) | undefined
): Promise<void> {
  await scheduler.runFor(durationMs);
  await flushMicrotasks();
  await yieldEventLoop();
  await partsLoaded();
  await after?.();
  await yieldEventLoop();
  await flushMicrotasks();
}

async function attemptRun(
  runFor: (durationMs: number) => Promise<void>,
  durationMs: number,
  logger: Logger
): Promise<void> {
  try {
    await runFor(durationMs);
  } catch (error) {
    logger.warn('harness wait pump skipped a scheduler run', {
      durationMs,
      cause: String(error),
    });
  }
}

export function createHarnessDomWait(args: {
  readonly scheduler: Pick<Session['scheduler'], 'underlying' | 'virtual'>;
  readonly runFor?: (durationMs: number) => Promise<void>;
}): { readonly clock: UnderlyingScheduler['clock']; readonly pump: WaitPump } {
  const { underlying, virtual } = args.scheduler;
  const { clock } = underlying;
  const runFor = args.runFor ?? ((durationMs) => underlying.runFor(durationMs));
  const logger = createLogger({
    name: 'harness-wait-pump',
    now: () => clock.now(),
  });
  const pump = async (): Promise<void> => {
    await attemptRun(runFor, 0, logger);
    await flushMicrotasks();

    const next = (() => {
      try {
        return (
          underlying.nextDueAt() ??
          (virtual ? clock.now() + HARNESS_WAIT_STEP_MS : null)
        );
      } catch {
        return null;
      }
    })();
    if (next !== null) {
      const delta = Math.max(0, next - clock.now());
      const step = Math.min(delta, HARNESS_WAIT_STEP_MS);
      if (step > 0) {
        await attemptRun(runFor, step, logger);
        await flushMicrotasks();
      }
    }

    await yieldEventLoop();
  };
  return { clock, pump };
}
