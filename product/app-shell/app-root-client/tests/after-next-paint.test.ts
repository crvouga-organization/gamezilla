import { expect, test } from 'bun:test';
import { afterPaint } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AnimationFramePort } from '@product/app-env-client/client-env';
import {
  afterNextPaint,
  createSerializedPaintYield,
} from '@product/app-root-client/turn-gap';
import { afterFirstRender } from '@product/ui-shell-client/opening';

function heldFrames(): AnimationFramePort & { paint: () => void } {
  const waiting: Array<(timestampMs: number) => void> = [];
  return {
    synchronizedWithPaint: true,
    request: (callback) => waiting.push(callback),
    cancel: () => {},
    paint: () => {
      for (const callback of waiting.splice(0)) callback(0);
    },
  };
}

async function drain(): Promise<void> {
  for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
}

test('afterFirstRender resolves in the task after the next frame', async () => {
  const time = createHarnessClock();
  const frames = heldFrames();
  let resolved = false;
  void afterFirstRender(time.timers, frames).then(() => {
    resolved = true;
  });
  frames.paint();
  await drain();
  expect(resolved).toBe(false);
  time.clock.advance(0);
  await drain();
  expect(resolved).toBe(true);
});

test('afterFirstRender falls back to a timer when no frame is painted', async () => {
  const time = createHarnessClock();
  let resolved = false;
  void afterFirstRender(time.timers, heldFrames()).then(() => {
    resolved = true;
  });
  time.clock.advance(49);
  await drain();
  expect(resolved).toBe(false);
  time.clock.advance(1);
  await drain();
  expect(resolved).toBe(true);
});

test('afterNextPaint resolves in the task after the next paint and falls back when hidden', async () => {
  const time = createHarnessClock();
  const frames = heldFrames();
  let painted = false;
  void afterNextPaint(time.timers, frames).then(() => {
    painted = true;
  });
  frames.paint();
  await drain();
  expect(painted).toBe(false);
  time.clock.advance(0);
  await drain();
  expect(painted).toBe(true);

  let hidden = false;
  void afterNextPaint(time.timers, heldFrames()).then(() => {
    hidden = true;
  });
  time.clock.advance(49);
  await drain();
  expect(hidden).toBe(false);
  time.clock.advance(1);
  await drain();
  time.clock.advance(0);
  await drain();
  expect(hidden).toBe(true);
});

// regression: health-account-paint-turns-share-one-frame
// regression: nightly-paint-turns-share-one-frame
test('afterNextPaint finishes concurrent waiters on separate paint frames', async () => {
  const time = createHarnessClock();
  const frames = heldFrames();
  const order: string[] = [];
  void afterNextPaint(time.timers, frames).then(() => order.push('first'));
  void afterNextPaint(time.timers, frames).then(() => order.push('second'));

  await drain();
  expect(order).toEqual([]);

  frames.paint();
  await drain();
  time.clock.advance(0);
  await drain();
  expect(order).toEqual(['first']);

  frames.paint();
  await drain();
  time.clock.advance(0);
  await drain();
  expect(order).toEqual(['first', 'second']);
});

// regression: health-after-next-paint-shares-frame-with-after-paint
test('afterNextPaint waits for the next paint when afterPaint already claimed the frame', async () => {
  const time = createHarnessClock();
  const frames = heldFrames();
  const order: string[] = [];
  afterPaint(frames, time.timers, () => order.push('afterPaint'));
  void afterNextPaint(time.timers, frames).then(() =>
    order.push('afterNextPaint')
  );

  frames.paint();
  await drain();
  time.clock.advance(0);
  await drain();
  expect(order).toEqual(['afterPaint']);

  frames.paint();
  await drain();
  time.clock.advance(0);
  await drain();
  expect(order).toEqual(['afterPaint', 'afterNextPaint']);
});

test('createSerializedPaintYield mounts concurrent deferred callers on separate paint frames', async () => {
  const time = createHarnessClock();
  const frames = heldFrames();
  const yieldTurn = createSerializedPaintYield(time.timers, frames);
  const order: string[] = [];
  void yieldTurn().then(() => order.push('first'));
  void yieldTurn().then(() => order.push('second'));

  await drain();
  expect(order).toEqual([]);

  frames.paint();
  await drain();
  time.clock.advance(0);
  await drain();
  expect(order).toEqual(['first']);

  frames.paint();
  await drain();
  time.clock.advance(0);
  await drain();
  expect(order).toEqual(['first', 'second']);
});

test('afterNextPaint invokes beforePostPaint before resolving on painted frames, never on the fallback timer', async () => {
  const time = createHarnessClock();
  const order: string[] = [];
  const frames = {
    ...heldFrames(),
    beforePostPaint: () => order.push('beforePostPaint'),
  };
  void afterNextPaint(time.timers, frames).then(() => {
    order.push('resolved');
  });
  frames.paint();
  await drain();
  time.clock.advance(0);
  await drain();
  expect(order).toEqual(['beforePostPaint', 'resolved']);

  const fallbackOrder: string[] = [];
  const hiddenFrames = {
    ...heldFrames(),
    beforePostPaint: () => fallbackOrder.push('beforePostPaint'),
  };
  void afterNextPaint(time.timers, hiddenFrames).then(() => {
    fallbackOrder.push('resolved');
  });
  time.clock.advance(50);
  await drain();
  time.clock.advance(0);
  await drain();
  expect(fallbackOrder).toEqual(['resolved']);
});

test('afterFirstRender invokes beforePostPaint before resolving on painted frames, never on the fallback timer', async () => {
  const time = createHarnessClock();
  const order: string[] = [];
  const frames = {
    ...heldFrames(),
    beforePostPaint: () => order.push('beforePostPaint'),
  };
  void afterFirstRender(time.timers, frames).then(() => {
    order.push('resolved');
  });
  frames.paint();
  time.clock.advance(0);
  await drain();
  expect(order).toEqual(['beforePostPaint', 'resolved']);

  const fallbackOrder: string[] = [];
  const hiddenFrames = {
    ...heldFrames(),
    beforePostPaint: () => fallbackOrder.push('beforePostPaint'),
  };
  void afterFirstRender(time.timers, hiddenFrames).then(() => {
    fallbackOrder.push('resolved');
  });
  time.clock.advance(50);
  await drain();
  expect(fallbackOrder).toEqual(['resolved']);
});
