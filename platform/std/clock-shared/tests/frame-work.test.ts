import { expect, test } from 'bun:test';
import { installForegroundWork } from '../src/foreground-work';
import { frameWork, runFrameSlices } from '../src/frame-work';
import { createHarnessClock } from '../src/harness-clock';

function fixture() {
  const { clock, timers } = createHarnessClock();
  const callbacks = new Set<(at: number) => void>();
  const frame = {
    request(draw: (at: number) => void) {
      callbacks.add(draw);
      return callbacks.size;
    },
    cancel: () => callbacks.clear(),
  };
  const queue = frameWork(frame, timers, clock.now);
  const paint = (at: number) => {
    for (const run of [...callbacks]) run(at);
  };
  return { queue, frame, clock, timers, paint, callbacks };
}

test.each([60, 90, 120])(
  'at %i Hz nonessential work yields after six percent of a frame',
  (hz) => {
    const { queue, clock, paint, timers, frame } = fixture();
    expect(frameWork(frame, timers, clock.now)).toBe(queue);
    const stop = queue.observe(() => true);
    for (let i = 0; i < 10; i++) paint((i * 1000) / hz);
    let count = 0;
    for (let i = 0; i < 20; i++)
      queue.submit({
        kind: 'refresh',
        checkpoints: 0,
        run() {
          count++;
          clock.advance(0.17);
        },
      });
    paint((10 * 1000) / hz);
    expect(count).toBe(Math.ceil(60 / hz / 0.17));
    stop();
  }
);

test('input reserves headroom while background and display work both make progress', () => {
  const { queue, clock, timers, paint, callbacks } = fixture();
  const foreground = installForegroundWork(clock, timers, () => undefined);
  try {
    clock.advance(810);
    foreground.interact();
    const seen: string[] = [];
    for (const kind of ['refresh', 'background'] as const) {
      for (let i = 0; i < 3; i++)
        queue.submit({
          kind,
          checkpoints: 0,
          run() {
            seen.push(kind + String(i));
            clock.advance(0.5);
          },
        });
    }
    expect(callbacks.size).toBe(1);
    for (let i = 0; i < 6; i++) {
      paint(16 * i);
      expect(seen).toHaveLength(i + 1);
    }
    expect(seen).toEqual([
      'refresh0',
      'background0',
      'refresh1',
      'background1',
      'refresh2',
      'background2',
    ]);
    expect(callbacks.size).toBe(0);
  } finally {
    foreground.dispose();
  }
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('a reentrant display update cannot crowd out another read or run twice in one paint', () => {
  const { queue, paint, callbacks } = fixture();
  const seen: number[] = [];
  queue.submit({
    kind: 'refresh',
    checkpoints: 0,
    run() {
      seen.push(1);
      queue.submit({
        kind: 'refresh',
        checkpoints: 0,
        run: () => seen.push(3),
      });
    },
  });
  queue.submit({ kind: 'refresh', checkpoints: 0, run: () => seen.push(2) });
  paint(0);
  expect(seen).toEqual([1, 2]);
  paint(16);
  expect(seen).toEqual([1, 2, 3]);
  expect(callbacks.size).toBe(0);
});

test('initial answers consume the same allowance as replies and the first answer can run immediately', async () => {
  const { queue, clock, callbacks, paint } = fixture();
  const seen: string[] = [];
  const cancel = queue.submit({
    kind: 'initial',
    checkpoints: 1,
    run() {
      seen.push('first');
      queueMicrotask(() => clock.advance(1));
    },
  });
  expect(cancel).toBeUndefined();
  queue.submit({
    kind: 'background',
    checkpoints: 0,
    run: () => seen.push('reply'),
  });
  queue.submit({
    kind: 'initial',
    checkpoints: 1,
    run: () => seen.push('second'),
  });
  await Promise.resolve();
  expect(seen).toEqual(['first']);
  expect(callbacks.size).toBe(1);
  paint(16);
  await Promise.resolve();
  expect(seen).toEqual(['first', 'second', 'reply']);
  expect(callbacks.size).toBe(0);
});

test('display and background targets include microtasks and report separate sample counts', async () => {
  const { queue, clock, paint } = fixture();
  expect(queue.inspect().display.withinTarget).toBeNull();
  for (let i = 1; i <= 20; i++) {
    queue.submit({
      kind: 'refresh',
      checkpoints: 1,
      run() {
        if (i === 1) queueMicrotask(() => clock.advance(1));
      },
    });
    paint(i * 16);
    await Promise.resolve();
    if (i === 19) expect(queue.inspect().display.withinTarget).toBe(false);
  }
  expect(queue.inspect().display).toEqual({
    samples: 20,
    worstMs: 1,
    overBudget: 1,
    withinTarget: true,
  });
  expect(queue.inspect().background.samples).toBe(0);
});

test('pooled replies wait for paint during active input and a failing callback cannot strand the queue', () => {
  const { queue, clock, timers, paint, callbacks } = fixture();
  const foreground = installForegroundWork(clock, timers, () => undefined);
  const applied: string[] = [];
  try {
    clock.advance(810);
    foreground.interact();
    queue.submit({
      kind: 'background',
      checkpoints: 0,
      run: () => {
        throw new Error('reply failed');
      },
    });
    queue.submit({
      kind: 'background',
      checkpoints: 0,
      run: () => applied.push('done'),
    });
    expect(applied).toHaveLength(0);
    expect(() => paint(16)).toThrow('reply failed');
    expect(callbacks.size).toBe(1);
    paint(32);
    expect(applied).toEqual(['done']);
  } finally {
    foreground.dispose();
  }
  expect(clock.pendingOneShotCount()).toBe(0);
});

test.each([60, 90, 120])(
  'cooperative work shares the %i Hz allowance and stops on abort',
  async (hz) => {
    const { queue, clock, paint, callbacks } = fixture();
    const stop = queue.observe(() => true);
    for (let i = 0; i < 10; i++) paint((i * 1000) / hz);
    const controller = new AbortController();
    let units = 0;
    const job = runFrameSlices(queue, controller.signal, (yieldNow) => {
      for (let i = units; i < 100; i++) {
        units++;
        clock.advance(0.05);
        if (yieldNow()) break;
      }
      return units === 100;
    });
    for (let i = 0; i < 6; i++) await Promise.resolve();
    expect(units).toBeGreaterThanOrEqual(Math.floor(1200 / hz));
    expect(units).toBeLessThanOrEqual(Math.ceil(1200 / hz) + 1);
    expect(queue.inspect().callback.worstMs).toBeLessThanOrEqual(0.5);
    controller.abort(new Error('obsolete'));
    await expect(job).rejects.toThrow('obsolete');
    stop();
    expect(callbacks.size).toBe(0);
    expect(clock.pendingOneShotCount()).toBe(0);
  }
);

test('cancellation preserves errors and wraps other reasons without scheduling more work', async () => {
  const { queue, callbacks, clock } = fixture();
  const controller = new AbortController();
  let calls = 0;
  const step = () => ++calls > 1;
  const job = runFrameSlices(queue, controller.signal, step);
  controller.abort('superseded');
  await expect(job).rejects.toMatchObject({
    message: 'Frame work cancelled',
    cause: 'superseded',
  });
  await expect(
    runFrameSlices(queue, controller.signal, step)
  ).rejects.toMatchObject({
    cause: 'superseded',
  });
  const reason = new Error('view closed');
  await expect(
    runFrameSlices(queue, AbortSignal.abort(reason), step)
  ).rejects.toBe(reason);
  expect(calls).toBe(1);
  expect(callbacks.size).toBe(0);
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('callback and downstream overruns are measured separately and slice errors release the queue', async () => {
  const { queue, clock, paint } = fixture();
  const controller = new AbortController();
  await expect(
    runFrameSlices(queue, controller.signal, () => {
      clock.advance(0.6);
      queueMicrotask(() => clock.advance(0.7));
      throw new Error('failed step');
    })
  ).rejects.toThrow('failed step');
  await Promise.resolve();
  expect(queue.inspect().callback.overBudget).toBe(1);
  expect(queue.inspect().downstream.overBudget).toBe(1);
  expect(queue.inspect().exhausted).toBe(1);
  let calls = 0;
  const job = runFrameSlices(queue, controller.signal, () => ++calls === 3);
  paint(16);
  await job;
  expect(calls).toBe(3);
});

test('active foreground hold suspends background frame work until released', () => {
  const { queue, clock, timers, paint, callbacks } = fixture();
  const foreground = installForegroundWork(clock, timers, () => undefined);
  try {
    clock.advance(810);
    const release = foreground.hold();
    const ran: string[] = [];
    queue.submit({
      kind: 'background',
      checkpoints: 0,
      run: () => ran.push('bg'),
    });
    expect(ran).toEqual([]);
    expect(callbacks.size).toBe(0);
    paint(16);
    expect(ran).toEqual([]);
    release();
    expect(callbacks.size).toBe(1);
    paint(32);
    expect(ran).toEqual(['bg']);
    expect(callbacks.size).toBe(0);
  } finally {
    foreground.dispose();
  }
});
