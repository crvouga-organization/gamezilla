import { expect, test } from 'bun:test';
import {
  installForegroundWork,
  whenForegroundIdle,
} from '@platform/clock-shared/foreground-work';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';

test('prewarming waits for startup, input, game and frame recovery without interrupting interactive work', () => {
  const { clock, timers } = createHarnessClock();
  const changes: boolean[] = [];
  const work = installForegroundWork(clock, timers, (value) =>
    changes.push(value)
  );
  try {
    const order: string[] = [];
    whenForegroundIdle(() => order.push('import'));
    const cancel = whenForegroundIdle(() => order.push('disposed'));
    whenForegroundIdle(() => order.push('mount'));
    clock.advance(790);
    for (let i = 0; i < 30; i++) work.interact();
    expect(clock.pendingOneShotCount()).toBe(1);
    clock.advance(100);
    const end = work.hold();
    const release = work.hold();
    work.slow(true);
    clock.advance(500);
    end();
    end();
    work.slow(false);
    work.hidden(true);
    release();
    cancel();
    expect(changes).toEqual([true]);
    expect(order).toEqual([]);
    work.hidden(false);
    clock.advance(32);
    expect(order).toEqual(['import']);
    work.interact();
    clock.advance(220);
    expect(order).toEqual(['import']);
    clock.advance(32);
    expect(order).toEqual(['import', 'mount']);
    expect(changes).toEqual([true, false, true, false]);
  } finally {
    work.dispose();
  }
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('disposing background work releases pressure and drops speculation', () => {
  const { clock, timers } = createHarnessClock();
  const work = installForegroundWork(clock, timers, () => undefined);
  let runs = 0;
  whenForegroundIdle(() => runs++);
  work.dispose();
  clock.advance(8000);
  expect(runs).toBe(0);
  whenForegroundIdle(() => runs++);
  expect(runs).toBe(1);
});
