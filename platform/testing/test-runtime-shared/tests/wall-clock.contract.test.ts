import { expect, test } from 'bun:test';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { realTimeRuntime } from '@platform/test-runtime-shared/real-time-runtime';
import { CapabilityError } from '@platform/test-runtime-shared/runtime-types';

test('a wall session clock progresses without advancing its scheduler', async () => {
  // regression: wall-session-clock-stalls
  const session = await realTimeRuntime({ network: 'none' }).open(41);
  try {
    const before = session.ports.clock.now();
    await new Promise<void>((resolve) => wallTimers.setTimeout(resolve, 10));
    expect(session.ports.clock.now()).toBeGreaterThan(before);
  } finally {
    await session.dispose();
  }
});

test('a wall runtime refuses pinned decisions instead of ignoring them', async () => {
  const runtime = realTimeRuntime({ network: 'model' });
  expect(runtime.caps.has('decisions')).toBe(false);
  await expect(runtime.open(1, {})).rejects.toBeInstanceOf(CapabilityError);
});
