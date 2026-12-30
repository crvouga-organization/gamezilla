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

function deviceThatSleeps() {
  const { clock: awake, timers } = createHarnessClock({ startMs: 0 });
  const listeners = new Set<() => void>();
  let sleptMs = 0;
  return {
    timers,
    clock: { now: () => awake.now() + sleptMs },
    visibility: {
      isVisible: () => true,
      subscribe: (onChange: () => void) => {
        listeners.add(onChange);
        return () => {
          listeners.delete(onChange);
        };
      },
    },
    stayAwake: (ms: number) => {
      awake.advance(ms);
      flush();
    },
    sleep: (ms: number) => {
      sleptMs += ms;
      for (const listener of listeners) listener();
    },
    listening: () => listeners.size,
    waiting: awake.pendingOneShotCount,
  };
}

function openPlan(device: ReturnType<typeof deviceThatSleeps>) {
  function Plan() {
    const plan = createTimedValue(
      (nowMs) => (nowMs < LAPSE_MS ? 'paid' : 'free'),
      (value) => (value === 'paid' ? LAPSE_MS : null)
    );
    return <Observation testId="plan">{plan()}</Observation>;
  }
  return render(() => (
    <ClockProvider
      clock={device.clock}
      timers={device.timers}
      visibility={device.visibility}
    >
      <Plan />
    </ClockProvider>
  ));
}

describe('createTimedValue', () => {
  test('replacing the clock moves a pending deadline to the new timers', () => {
    const first = createHarnessClock({ startMs: 0 });
    const next = createHarnessClock({ startMs: LAPSE_MS - 1 });
    const [time, replace] = createSignal(first);
    function Probe() {
      const phase = createTimedValue(
        (now) => (now < LAPSE_MS ? 'waiting' : 'ready'),
        (value) => (value === 'waiting' ? LAPSE_MS : null)
      );
      return <Observation testId="phase">{phase()}</Observation>;
    }
    const view = render(() => (
      <ClockProvider clock={time().clock} timers={time().timers}>
        <Probe />
      </ClockProvider>
    ));
    expect(first.clock.pendingOneShotCount()).toBe(1);
    replace(next);
    flush();
    expect(first.clock.pendingOneShotCount()).toBe(0);
    expect(next.clock.pendingOneShotCount()).toBe(1);
    next.clock.advance(1);
    flush();
    expect(view.getByTestId('phase')).toHaveTextContent('ready');
    expect(next.clock.pendingOneShotCount()).toBe(0);
    view.unmount();
  });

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

// regression: times-stand-still-after-sleep
test('an instant that passed while the device slept is noticed when the app comes back', () => {
  const device = deviceThatSleeps();
  const view = openPlan(device);
  expect(view.getByTestId('plan')).toHaveTextContent('paid');
  device.sleep(LAPSE_MS);
  device.stayAwake(0);
  expect(view.getByTestId('plan')).toHaveTextContent('free');
  expect(device.waiting()).toBe(0);
});

test('a device that wakes up early waits only for the time that is left', () => {
  const device = deviceThatSleeps();
  const view = openPlan(device);
  device.sleep(LAPSE_MS - 10);
  expect(device.waiting()).toBe(1);
  device.stayAwake(9);
  expect(view.getByTestId('plan')).toHaveTextContent('paid');
  device.stayAwake(1);
  expect(view.getByTestId('plan')).toHaveTextContent('free');
});

test('a closed screen neither waits nor listens for the device to wake up', () => {
  const device = deviceThatSleeps();
  const view = openPlan(device);
  expect(device.listening()).toBe(1);
  view.unmount();
  expect(device.listening()).toBe(0);
  expect(device.waiting()).toBe(0);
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
