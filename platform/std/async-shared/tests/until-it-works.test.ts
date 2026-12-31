import { describe, expect, test } from 'bun:test';
import {
  onceItWorked,
  pauseAfterFailures,
  startLater,
  tellOnce,
  untilItWorks,
} from '@platform/async-shared/until-it-works';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';

async function settle(): Promise<void> {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve();
}

async function pass(
  clock: ReturnType<typeof createHarnessClock>['clock'],
  ms: number
): Promise<void> {
  const until = clock.now() + ms;
  for (let turn = 0; turn < 100; turn++) {
    const next = clock.nextDueAt();
    if (next === null || next > until) break;
    clock.set(next);
    await settle();
  }
  clock.set(until);
  await settle();
}

function flaky(failuresBefore: number) {
  const { clock, timers } = createHarnessClock();
  const tries: number[] = [];
  const told: { readonly message: string; readonly failures: number }[] = [];
  const done: string[] = [];
  const stop = untilItWorks({
    timers,
    work: async () => {
      tries.push(clock.now());
      if (tries.length <= failuresBefore) throw new Error('not yet');
      return 'worked';
    },
    done: (value) => done.push(value),
    failed: (error, failures) =>
      told.push({
        message: error instanceof Error ? error.message : '',
        failures,
      }),
  });
  return { clock, tries, told, done, stop };
}

describe('work that must succeed one day', () => {
  test('is done once when nothing goes wrong', async () => {
    const run = flaky(0);
    await settle();
    await pass(run.clock, 120_000);
    expect(run.tries).toHaveLength(1);
    expect(run.done).toEqual(['worked']);
    expect(run.told).toEqual([]);
  });

  test('is tried again after a pause that doubles up to half a minute', async () => {
    const run = flaky(8);
    const start = run.clock.now();
    await settle();
    await pass(run.clock, 300_000);
    expect(run.tries.map((at) => (at - start) / 1000)).toEqual([
      0, 1, 3, 7, 15, 31, 61, 91, 121,
    ]);
    expect(run.done).toEqual(['worked']);
    expect(run.told.map(({ failures }) => failures)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(run.told[0]?.message).toBe('not yet');
  });

  test('is left alone once nobody wants it any more', async () => {
    const waiting = flaky(3);
    await settle();
    waiting.stop();
    await pass(waiting.clock, 120_000);
    expect(waiting.tries).toHaveLength(1);

    const underWay = flaky(0);
    underWay.stop();
    await settle();
    expect(underWay.done).toEqual([]);

    const failing = flaky(9);
    failing.stop();
    await settle();
    await pass(failing.clock, 120_000);
    expect(failing.told).toEqual([]);
    expect(failing.tries).toHaveLength(1);
  });

  test('can see between two of its steps that nobody wants it any more', async () => {
    const { timers } = createHarnessClock();
    const steps: string[] = [];
    const inTwoSteps = (name: string) =>
      untilItWorks({
        timers,
        work: async (isWanted) => {
          await Promise.resolve();
          if (isWanted()) steps.push(name);
        },
      });
    inTwoSteps('left')();
    inTwoSteps('wanted');
    await settle();
    expect(steps).toEqual(['wanted']);
  });

  test('never waits before the first failure', () => {
    expect(() => pauseAfterFailures(0)).toThrow('only work that failed');
  });
});

describe('work that begins once there is room for it', () => {
  function started() {
    const log: string[] = [];
    return {
      log,
      start: () => {
        log.push('started');
        return () => void log.push('stopped');
      },
    };
  }

  test('begins at once when it need not wait', () => {
    const { log, start } = started();
    const stop = startLater(null, start);
    expect(log).toEqual(['started']);
    stop();
    expect(log).toEqual(['started', 'stopped']);
  });

  test('begins when it is called, unless nobody wants it by then', () => {
    const waiting: (() => void)[] = [];
    const wanted = started();
    const stop = startLater((begin) => waiting.push(begin), wanted.start);
    expect(wanted.log).toEqual([]);
    waiting.shift()?.();
    stop();
    expect(wanted.log).toEqual(['started', 'stopped']);

    const left = started();
    startLater((begin) => waiting.push(begin), left.start)();
    waiting.shift()?.();
    expect(left.log).toEqual([]);
  });
});

describe('an answer kept for later', () => {
  test('is asked for once, also by several at the same time', async () => {
    let asked = 0;
    const answer = onceItWorked(async () => {
      asked += 1;
      return asked;
    });
    expect(await Promise.all([answer(), answer()])).toEqual([1, 1]);
    expect(await answer()).toBe(1);
  });

  test('is asked for again after a failure', async () => {
    let asked = 0;
    const answer = onceItWorked(async () => {
      asked += 1;
      if (asked === 1) throw new Error('offline');
      return asked;
    });
    const first = await Promise.allSettled([answer(), answer()]);
    expect(first.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    expect(asked).toBe(1);
    expect(await answer()).toBe(2);
    expect(await answer()).toBe(2);
  });
});

test('a failure is told once, a failed download never', () => {
  const told: string[] = [];
  const tell = tellOnce((error) => told.push(String(error)));
  tell(new TypeError('Failed to fetch dynamically imported module: /a.js'));
  expect(told).toEqual([]);
  tell(new Error('the database is closed'));
  tell(new Error('the database is closed'));
  expect(told).toEqual(['Error: the database is closed']);
});
