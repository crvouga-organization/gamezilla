import { expect, test } from 'bun:test';
import { bindFrameScheduler } from '../src/frame-scheduler';

test('a browser must support both requesting and cancelling a frame', () => {
  expect(bindFrameScheduler({})).toBeNull();
  expect(bindFrameScheduler({ requestAnimationFrame: () => 1 })).toBeNull();
  expect(
    bindFrameScheduler({ cancelAnimationFrame: () => undefined })
  ).toBeNull();
});

test('frame callbacks and cancellation stay bound to their original browser', () => {
  const host = {
    pending: 0,
    requestAnimationFrame(callback: (time: number) => void) {
      callback(42);
      this.pending = 7;
      return this.pending;
    },
    cancelAnimationFrame(handle: number) {
      if (this.pending === handle) this.pending = 0;
    },
  };
  const scheduler = bindFrameScheduler(host);
  if (!scheduler) throw new Error('Missing frame scheduler');
  const samples: number[] = [];
  const handle = scheduler.requestAnimationFrame((time) => samples.push(time));
  expect(samples).toEqual([42]);
  expect(host.pending).toBe(7);
  scheduler.cancelAnimationFrame(handle);
  expect(host.pending).toBe(0);
});
