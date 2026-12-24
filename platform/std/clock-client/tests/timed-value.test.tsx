// regression: grace-end-never-reached-open-screen
import { describe, expect, test } from 'bun:test';
import { ClockProvider, createTimedValue } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import { render } from '@solidjs/testing-library';
import type { Accessor } from 'solid-js';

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
});
