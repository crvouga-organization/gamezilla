import { expect, test } from 'bun:test';
import { useDisplayRefresh } from '@platform/clock-client/display-refresh';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { render } from '@solidjs/testing-library';

function setup() {
  const { clock, timers } = createHarnessClock();
  let refresh: ReturnType<typeof useDisplayRefresh>;
  const panes: NonNullable<typeof refresh>[] = [];
  const frames = new Set<(at: number) => void>();
  const frame = {
    synchronizedWithPaint: true,
    monotonicNow: clock.now,
    request(callback: (at: number) => void) {
      frames.add(callback);
      return 1;
    },
    cancel: () => frames.clear(),
  };
  function Probe() {
    refresh = useDisplayRefresh();
    if (refresh) panes.push(refresh);
    return null;
  }
  const view = render(() => (
    <ClockProvider frame={frame} clock={clock} timers={timers}>
      <Probe />
      <Probe />
    </ClockProvider>
  ));
  if (!refresh) throw new Error('display queue missing');
  const paint = () => {
    for (const run of [...frames]) run(clock.now());
  };
  return { refresh, panes, frames, paint, clock, view };
}

async function checkpoint() {
  for (let i = 0; i < 32; i++) await Promise.resolve();
}

test('two top-level panes share the same display budget', async () => {
  const { panes, frames, clock, paint, view } = setup();
  const seen: number[] = [];
  panes.forEach((refresh, i) =>
    refresh(() => {
      seen.push(i);
      clock.advance(1);
    })
  );
  expect(frames.size).toBe(1);
  paint();
  await checkpoint();
  expect(seen).toEqual([0]);
  paint();
  await checkpoint();
  expect(seen).toEqual([0, 1]);
  view.unmount();
});

test('repeated reads coalesce and a costly reactive turn yields before another callback', async () => {
  const { refresh, frames, clock, paint, view } = setup();
  const seen: number[] = [];
  const run = () => {
    seen.push(-1);
    queueMicrotask(() => clock.advance(2));
  };
  refresh(run);
  refresh(run);
  for (let i = 0; i < 10; i++) refresh(() => seen.push(i));
  expect(frames.size).toBe(1);
  paint();
  await Promise.resolve();
  await Promise.resolve();
  expect(seen).toEqual([-1]);
  expect(frames.size).toBe(1);
  paint();
  await checkpoint();
  expect(seen).toEqual([-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(frames.size).toBe(0);
  expect(clock.pendingOneShotCount()).toBe(0);
  view.unmount();
});

test('suspended frames drain with a cap and cancelled work never publishes', async () => {
  const { refresh, frames, clock, view } = setup();
  let count = 0;
  for (let i = 0; i < 30; i++) refresh(() => count++);
  const cancel = refresh(() => (count += 999));
  cancel();
  clock.advance(81);
  await checkpoint();
  expect(count).toBe(24);
  clock.advance(81);
  await checkpoint();
  expect(count).toBe(30);
  refresh(() => count++);
  view.unmount();
  expect(frames.size).toBe(0);
  expect(clock.pendingOneShotCount()).toBe(0);
});
