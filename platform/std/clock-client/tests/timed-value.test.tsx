// regression: grace-end-never-reached-open-screen
import { describe, expect, test } from 'bun:test';
import { createDisplayTimedValue } from '@platform/clock-client/display-refresh';
import { ClockProvider, createTimedValue } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ScreenActivityContext } from '@platform/solid-context-client/screen-activity';
import { Observation } from '@platform/ui-evidence-client/testing';
import { render } from '@solidjs/testing-library';
import type { Accessor } from 'solid-js';
import { createSignal, flush } from 'solid-js';

const LAPSE_MS = 1_000;

describe('createTimedValue', () => {
  test('a value that lapses at a known instant updates then, without a nudge', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    let read: Accessor<string> = () => 'unset';
    function Probe() {
      read = createTimedValue(
        (nowMs) => (nowMs < LAPSE_MS ? 'paid' : 'free'),
        (value) => (value === 'paid' ? LAPSE_MS : null)
      );
      return <Observation>{read()}</Observation>;
    }
    render(() => (
      <ClockProvider clock={clock} timers={timers}>
        <Probe />
      </ClockProvider>
    ));
    expect(read()).toBe('paid');
    clock.advance(LAPSE_MS - 1);
    expect(read()).toBe('paid');
    expect(clock.pendingOneShotCount()).toBe(1);
    clock.advance(1);
    expect(read()).toBe('free');
    expect(clock.pendingOneShotCount()).toBe(0);
  });

  test('a device whose clock only ticks every 100 ms waits for the deadline again', () => {
    const { clock, timers } = createHarnessClock({ startMs: LAPSE_MS });
    const coarse = { now: () => Math.floor(clock.now() / 100) * 100 };
    const lapsesAt = LAPSE_MS + 50;
    function Probe() {
      const read = createTimedValue(
        (nowMs) => (nowMs < lapsesAt ? 'paid' : 'free'),
        (value) => (value === 'paid' ? lapsesAt : null)
      );
      return <Observation testId="plan">{read()}</Observation>;
    }
    const view = render(() => (
      <ClockProvider clock={coarse} timers={timers}>
        <Probe />
      </ClockProvider>
    ));
    clock.advance(50);
    flush();
    expect(view.getByTestId('plan')).toHaveTextContent('paid');
    expect(clock.pendingOneShotCount()).toBe(1);
    clock.advance(50);
    flush();
    expect(view.getByTestId('plan')).toHaveTextContent('free');
    view.unmount();
  });
});

test('hidden display clocks release deadlines and catch up once when shown', () => {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const [active, show] = createSignal(false);
  function Probe() {
    const read = createDisplayTimedValue(
      (now) => now,
      (_, now) => now + 1000
    );
    return <Observation testId="now">{read()}</Observation>;
  }
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ScreenActivityContext value={{ active }}>
        <Probe />
      </ScreenActivityContext>
    </ClockProvider>
  ));
  expect(clock.pendingOneShotCount()).toBe(0);
  show(true);
  flush();
  expect(clock.pendingOneShotCount()).toBe(1);
  show(false);
  flush();
  expect(clock.pendingOneShotCount()).toBe(0);
  clock.advance(5050);
  show(true);
  flush();
  expect(view.getByTestId('now')).toHaveTextContent('5050');
  view.unmount();
  expect(clock.pendingOneShotCount()).toBe(0);
});
