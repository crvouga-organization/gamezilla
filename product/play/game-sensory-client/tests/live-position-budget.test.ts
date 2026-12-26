import { expect, test } from 'bun:test';
import { observeLivePosition } from '../src/live-position';

test('only continuous active frames include sample and publication work, excluding suspension', () => {
  const costs: number[][] = [];
  let draw: (at: number) => void = () => {};
  let signal: () => void = () => {};
  let visible = true;
  let now = 0;
  const stop = observeLivePosition({
    frames: {
      request: (callback) => {
        draw = callback;
        return 1;
      },
      cancel: () => {},
    },
    visibility: {
      isVisible: () => visible,
      subscribe: (listener) => {
        signal = listener;
        return () => {};
      },
    },
    now: () => now,
    framed: (interval, work) => costs.push([interval, work]),
    sample: () => {
      now += 0.5;
      return { position: 'a', paused: false, stale: false };
    },
    changed: () => {
      now += 0.75;
    },
    release: () => {},
    refresh: () => {},
  });
  draw(8);
  draw(16);
  visible = false;
  signal();
  visible = true;
  signal();
  draw(1000);
  draw(1016);
  stop();
  expect(costs).toEqual([
    [8, 1.25],
    [16, 1.25],
  ]);
});
