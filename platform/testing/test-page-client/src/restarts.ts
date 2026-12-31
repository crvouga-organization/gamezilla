import { isEqual } from '@platform/equal-shared/is-equal';
import type { StrayErrors } from '@platform/test-runtime-shared/stray-errors';
import { watchTimers } from '@platform/test-runtime-shared/timers';
import { OBSERVE } from 'solid-js';
import { attribution } from 'solid-js/attribution';

class RestartForNothing extends Error {
  override readonly name = 'RestartForNothing';
}

const REMEMBERED_RUNS = 1_000;
const QUOTED_LENGTH = 160;

const QUIET = {
  log: false,
  checks: false,
  holds: false,
  longHolds: false,
  waterfalls: false,
  graphGrowth: false,
  abandonedFlights: false,
  fallbackFlashes: false,
  stackedHolds: false,
  optimisticReverts: false,
  historyLimit: 1,
} as const;

function ranForNothing(effect: object): boolean {
  const value: unknown = Reflect.get(effect, '_value');
  return (
    value !== undefined && isEqual(Reflect.get(effect, '_prevValue'), value)
  );
}

function codeOf(effect: object): string {
  return String(Reflect.get(effect, '_effectFn'))
    .replace(/\s+/g, ' ')
    .slice(0, QUOTED_LENGTH);
}

function followTimers() {
  let lost: { readonly ms: number; readonly passedMs: number } | undefined;
  let restarted: RestartForNothing | undefined;
  return {
    restarted: () => restarted,
    nextRun: () => {
      lost = undefined;
      restarted = undefined;
    },
    stop: watchTimers({
      set: (ms) => {
        if (lost?.ms !== ms) return;
        restarted ??= new RestartForNothing(
          `A timer of ${String(ms)} ms starts again after ${String(lost.passedMs)} ms although nothing it depends on has changed`
        );
      },
      calledOff: (ms, passedMs) => {
        if (passedMs > 0) lost = { ms, passedMs };
      },
    }),
  };
}

export const RESTARTS: StrayErrors = {
  listen: (hear) => {
    if (!OBSERVE) return () => undefined;
    const release = attribution.enable(QUIET);
    const timers = followTimers();
    const idle = new Map<number, object>();
    const stops = [
      timers.stop,
      OBSERVE.records.subscribe('rerun', (event, live) => {
        timers.nextRun();
        if (event.nodeKind !== 'effect' || !ranForNothing(live)) return;
        if (idle.size >= REMEMBERED_RUNS) idle.clear();
        idle.set(event.run, live);
      }),
      OBSERVE.records.subscribe('effect', ({ run }) => {
        const found = timers.restarted();
        timers.nextRun();
        if (found !== undefined && run !== undefined && idle.has(run))
          hear(found);
      }),
      OBSERVE.records.subscribe('flush', ({ changes }) => {
        for (const { origin } of changes) {
          if (origin?.kind !== 'effect' || origin.run === undefined) continue;
          const effect = idle.get(origin.run);
          if (effect === undefined) continue;
          idle.delete(origin.run);
          hear(
            new RestartForNothing(
              `An effect runs again although nothing it looks at has changed, and overwrites what the screen knows: ${codeOf(effect)}`
            )
          );
        }
      }),
    ];
    return () => {
      for (const stop of stops) stop();
      release();
    };
  },
};
