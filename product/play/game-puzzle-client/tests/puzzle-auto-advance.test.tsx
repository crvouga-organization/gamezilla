import { afterEach, expect, test } from 'bun:test';
import { useAdvanceTimer } from '@product/game-puzzle-client/use-puzzle-auto-advance';
import type { SolveStatus } from '@product/game-puzzle-shared/solve-status';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { cleanup, render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function timer(delay: number | null) {
  const { clock, timers } = createHarnessClock();
  const [status, setStatus] = createSignal<SolveStatus>('solving');
  const [canDrive, setCanDrive] = createSignal(true);
  const [busy, setBusy] = createSignal(true);
  let advanced = 0;
  function Probe(): JSX.Element {
    useAdvanceTimer(
      {
        status,
        canDrive,
        onNext: () => {
          advanced += 1;
        },
      },
      () => delay,
      busy
    );
    return null;
  }
  render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Probe />
    </ClockProvider>
  ));
  setStatus('solved');
  flush();
  return {
    setBusy,
    setCanDrive,
    setStatus,
    advance: (ms: number) => {
      flush();
      clock.advance(ms);
      flush();
      return advanced;
    },
  };
}

test('the timer waits for the final words and advances just once', () => {
  const probe = timer(1000);
  expect(probe.advance(1000)).toBe(0);
  expect(probe.advance(750)).toBe(0);
  probe.setBusy(false);
  expect(probe.advance(0)).toBe(1);
  expect(probe.advance(10000)).toBe(1);
});

test('a stalled speaker cannot extend the five seconds from the solve', () => {
  const probe = timer(1000);
  expect(probe.advance(1000)).toBe(0);
  expect(probe.advance(3999)).toBe(0);
  expect(probe.advance(1)).toBe(1);
  probe.setBusy(false);
  expect(probe.advance(0)).toBe(1);
});

test('losing the turn or starting another puzzle cancels the pending advance', () => {
  const first = timer(1000);
  expect(first.advance(1000)).toBe(0);
  first.setCanDrive(false);
  first.setBusy(false);
  expect(first.advance(10000)).toBe(0);
  const second = timer(1000);
  expect(second.advance(1000)).toBe(0);
  second.setStatus('solving');
  second.setBusy(false);
  expect(second.advance(10000)).toBe(0);
});

test('immediate, off and a quiet delayed advance follow the chosen setting', () => {
  expect(timer(0).advance(0)).toBe(1);
  expect(timer(null).advance(10000)).toBe(0);
  const probe = timer(1000);
  probe.setBusy(false);
  expect(probe.advance(999)).toBe(0);
  expect(probe.advance(1)).toBe(1);
});
