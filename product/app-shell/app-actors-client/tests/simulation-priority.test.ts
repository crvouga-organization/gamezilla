import { expect, test } from 'bun:test';
import { installForegroundWork } from '@platform/clock-shared/foreground-work';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { prioritizeSimulation } from '../src/simulation-priority';

test('simulation pressure follows every live game port through close and fallback', () => {
  const { clock, timers } = createHarnessClock();
  const work = installForegroundWork(clock, timers, () => undefined);
  try {
    const open = prioritizeSimulation(
      (name) =>
        name === 'offline-simulation'
          ? null
          : { listen() {}, post() {}, close() {} },
      work.hold
    );
    clock.advance(900);
    open('room-replay');
    open('offline-simulation');
    expect(work.limited()).toBe(false);
    const one = open('pong-simulation');
    const two = open('light-cycles-3-simulation');
    one?.close();
    expect(work.limited()).toBe(true);
    two?.close();
    expect(work.limited()).toBe(false);
  } finally {
    work.dispose();
  }
});
