import { expect, test } from 'bun:test';
import type { AnimationFramePort } from '@libs/app-env-client-ts/client-env';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { afterFirstRender } from '@pkgs/ui-shell-client-ts/opening';

function heldFrames(): AnimationFramePort & { paint: () => void } {
  const waiting: Array<(timestampMs: number) => void> = [];
  return {
    request: (callback) => waiting.push(callback),
    cancel: () => {},
    paint: () => {
      for (const callback of waiting.splice(0)) callback(0);
    },
  };
}

async function drain(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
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
