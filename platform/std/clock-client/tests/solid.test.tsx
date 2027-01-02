import { describe, expect, test } from 'bun:test';
import { useShownChoice } from '@platform/clock-client/shown-choice';
import {
  afterPaint,
  ClockProvider,
  type FramePort,
  useClock,
  useOptionalFramePort,
  useOptionalVisibilityPort,
  useTimers,
} from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import { render, screen } from '@solidjs/testing-library';
import { createSignal, flush, onCleanup } from 'solid-js';

function Probe() {
  useClock();
  return <Observation />;
}

function renderProbe() {
  return render(() => <Probe />);
}

describe('ClockProvider (solid)', () => {
  test('exposes injected clock and timers', () => {
    const harness = createHarnessClock({ startMs: 5_000 });
    function Ticker() {
      const clock = useClock();
      const timers = useTimers();
      const [now, setNow] = createSignal(clock.now());
      const handle = timers.setInterval(() => setNow(clock.now()), 1_000);
      onCleanup(() => timers.clearInterval(handle));
      return <Observation subject="result">{now()}</Observation>;
    }
    render(() => (
      <ClockProvider clock={harness.clock} timers={harness.timers}>
        <Ticker />
      </ClockProvider>
    ));
    expect(screen.getByRole('status')).toHaveTextContent('5000');
    harness.clock.advance(2_000);
    expect(screen.getByRole('status')).toHaveTextContent('7000');
  });

  test('throws without a provider', () => {
    expect(() => renderProbe()).toThrow('Clock: provider missing');
  });

  test('optional frame and visibility ports return undefined without a provider', () => {
    let frame: ReturnType<typeof useOptionalFramePort> = undefined;
    let visibility: ReturnType<typeof useOptionalVisibilityPort> = undefined;
    function OptionalProbe() {
      frame = useOptionalFramePort();
      visibility = useOptionalVisibilityPort();
      return <Observation testId="optional-probe" />;
    }
    render(() => <OptionalProbe />);
    expect(screen.getByTestId('optional-probe')).toBeTruthy();
    expect(frame).toBeUndefined();
    expect(visibility).toBeUndefined();
  });
});

function createControlledFramePort() {
  const callbacks = new Map<number, (at: number) => void>();
  const cancelled: number[] = [];
  let nextId = 0;
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (cb) => {
      nextId += 1;
      callbacks.set(nextId, cb);
      return nextId;
    },
    cancel: (id) => {
      cancelled.push(id);
      callbacks.delete(id);
    },
  };
  const paint = (): void => {
    for (const cb of [...callbacks.values()]) cb(0);
    callbacks.clear();
  };
  return { frame, callbacks, cancelled, paint };
}

describe('useShownChoice', () => {
  test('keeps a pending paint on repeated same-choice taps and cancels on another choice', () => {
    const harness = createHarnessClock();
    const { frame, callbacks, cancelled, paint } = createControlledFramePort();
    const opened: string[] = [];
    let shown: ReturnType<typeof useShownChoice> | undefined;
    function ChoiceProbe() {
      shown = useShownChoice();
      return <Observation>{shown.opening() ?? 'idle'}</Observation>;
    }
    const view = render(() => (
      <ClockProvider
        clock={harness.clock}
        timers={harness.timers}
        frame={frame}
      >
        <ChoiceProbe />
      </ClockProvider>
    ));
    try {
      shown?.openAfterShowing('vs-human', () => opened.push('vs-human'));
      shown?.openAfterShowing('vs-human', () => opened.push('vs-human-2'));
      flush();
      expect(cancelled).toEqual([]);
      expect(callbacks.size).toBe(1);

      shown?.openAfterShowing('vs-bot', () => opened.push('vs-bot'));
      flush();
      expect(cancelled).toEqual([1]);

      paint();
      harness.clock.advance(0);
      flush();
      expect(opened).toEqual(['vs-bot']);
    } finally {
      view.unmount();
    }
  });
});

describe('afterPaint beforePostPaint hook', () => {
  test('invokes frame.beforePostPaint right before a painted afterPaint callback', () => {
    const harness = createHarnessClock();
    const { frame: base, paint } = createControlledFramePort();
    const order: string[] = [];
    const frame: FramePort = {
      ...base,
      beforePostPaint: () => order.push('before'),
    };
    afterPaint(frame, harness.timers, () => order.push('work'));
    expect(order).toEqual([]);
    paint();
    expect(order).toEqual([]);
    harness.clock.advance(0);
    expect(order).toEqual(['before', 'work']);
  });

  test('does not invoke beforePostPaint on the synchronous fallback path without synchronized paint', () => {
    const harness = createHarnessClock();
    const order: string[] = [];
    const frame: FramePort = {
      synchronizedWithPaint: false,
      request: () => 0,
      cancel: () => undefined,
      beforePostPaint: () => order.push('before'),
    };
    afterPaint(frame, harness.timers, () => order.push('sync'));
    expect(order).toEqual(['sync']);
  });

  test('yields remaining afterPaint callbacks to the next paint once a frame exceeds its 8 ms budget', () => {
    const harness = createHarnessClock();
    const { frame: base, paint } = createControlledFramePort();
    let nowMs = 100;
    const events: string[] = [];
    const frame: FramePort = {
      ...base,
      monotonicNow: () => nowMs,
      beforePostPaint: () => events.push('before'),
    };
    afterPaint(frame, harness.timers, () => {
      events.push('heavy-1');
      nowMs += 12;
    });
    afterPaint(frame, harness.timers, () => {
      events.push('fast-2');
      nowMs += 2;
    });
    afterPaint(frame, harness.timers, () => {
      events.push('fast-3');
      nowMs += 2;
    });

    paint();
    harness.clock.advance(0);
    expect(events).toEqual(['before', 'heavy-1']);

    paint();
    harness.clock.advance(0);
    expect(events).toEqual(['before', 'heavy-1', 'before', 'fast-2', 'fast-3']);
  });

  test('counts beforePostPaint work against the budget and yields the first callback when it is spent (regression: post-paint drain overshot its budget)', () => {
    const harness = createHarnessClock();
    const { frame: base, paint } = createControlledFramePort();
    let nowMs = 100;
    let spentOnce = false;
    const events: string[] = [];
    const frame: FramePort = {
      ...base,
      monotonicNow: () => nowMs,
      beforePostPaint: () => {
        events.push('before');
        if (!spentOnce) {
          spentOnce = true;
          nowMs += 12;
        }
      },
    };
    afterPaint(frame, harness.timers, () => events.push('work'));

    paint();
    harness.clock.advance(0);
    expect(events).toEqual(['before']);

    paint();
    harness.clock.advance(0);
    expect(events).toEqual(['before', 'before', 'work']);
  });
});
