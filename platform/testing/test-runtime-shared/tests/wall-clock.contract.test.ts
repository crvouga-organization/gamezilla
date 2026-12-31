import { expect, test } from 'bun:test';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { realTimeRuntime } from '@platform/test-runtime-shared/real-time-runtime';
import { CapabilityError } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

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

const localHour = (): number => new Date(Date.UTC(2025, 0, 1)).getHours();

test('a session lives in its own time zone and leaves it behind when it ends', async () => {
  const outside = localHour();
  const session = await virtualTimeRuntime().open(1, undefined, {
    startsAt: 86_400_000,
    zone: 'Pacific/Kiritimati',
  });
  try {
    expect(session.ports.clock.now()).toBe(86_400_000);
    expect(localHour()).toBe(14);
  } finally {
    await session.dispose();
  }
  expect(localHour()).toBe(outside);
});

test('a session that never opened leaves its time zone behind', async () => {
  const outside = localHour();
  const broken = virtualTimeRuntime().with(() => {
    throw new Error('no such port');
  });
  await expect(
    broken.open(1, undefined, { zone: 'Pacific/Kiritimati' })
  ).rejects.toThrow('no such port');
  expect(localHour()).toBe(outside);
});

test('a wall runtime refuses another date or time zone', async () => {
  const runtime = realTimeRuntime({ network: 'none' });
  for (const moment of [{ startsAt: 5 }, { zone: 'UTC' }] as const)
    await expect(runtime.open(1, undefined, moment)).rejects.toBeInstanceOf(
      CapabilityError
    );
});

test('virtual time is told in whole milliseconds, as a device tells it, while timers keep their exact moment', async () => {
  // regression: rooms-and-apps-read-fractions-of-a-millisecond
  const frameMs = 1000 / 60;
  const session = await virtualTimeRuntime().open(1);
  try {
    const { clock, timers } = session.ports;
    const frames: { told: number; exact: number }[] = [];
    timers.setInterval(
      () =>
        frames.push({
          told: clock.now(),
          exact: session.scheduler.clock.now(),
        }),
      frameMs
    );
    await session.advanceTime(3 * frameMs);
    expect(frames.map(({ told }) => told)).toEqual([16, 33, 50]);
    expect(frames[0]?.exact).toBe(frameMs);
  } finally {
    await session.dispose();
  }
});
