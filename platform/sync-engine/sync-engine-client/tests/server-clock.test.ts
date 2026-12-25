import { expect, test } from 'bun:test';
import { formatCheckpoint } from '@platform/sync-engine-shared/commit-checkpoint';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import { createServerClock } from '../src/transport-listeners';

const START_MS = 1_800_000_000_000;

function reply(serverMs: number): readonly QueryResponse[] {
  return [
    {
      status: 'ok',
      checkpoint: formatCheckpoint(serverMs, 1),
      hash: 'games',
      tables: {},
    },
  ];
}

function device(aheadOfDeviceMs: number) {
  let deviceMs = START_MS;
  const told: number[] = [];
  const clock = createServerClock({
    now: () => deviceMs,
    learned: (serverAheadMs) => told.push(serverAheadMs),
  });
  const travel = async (outMs: number, backMs: number) => {
    deviceMs += outMs;
    const serverMs = deviceMs + aheadOfDeviceMs;
    deviceMs += backMs;
    return serverMs;
  };
  return {
    told,
    ask: (outMs: number, backMs: number) =>
      clock.queries(async () => reply(await travel(outMs, backMs)))(undefined),
    save: (outMs: number, backMs: number) =>
      clock.uploads(async () => ({
        serverTimeMs: await travel(outMs, backMs),
      }))(undefined),
    ahead: () => told.at(-1) ?? 0,
  };
}

test('a device half a minute slow learns the server time from one reply', async () => {
  const slow = device(30_000);
  await slow.ask(40, 60);
  expect(Math.abs(slow.ahead() - 30_000)).toBeLessThanOrEqual(100);
});

test('a device half a minute fast learns the server time from one saved change', async () => {
  const fast = device(-30_000);
  await fast.save(40, 60);
  expect(Math.abs(fast.ahead() + 30_000)).toBeLessThanOrEqual(100);
});

test('a device with the right time is never corrected, however slow the network', async () => {
  const right = device(0);
  await right.ask(9_000, 50);
  await right.ask(50, 9_000);
  await right.save(4_000, 4_000);
  expect(right.told.every((ahead) => ahead === 0)).toBe(true);
});

test('a slow reply never undoes what a quick one proved', async () => {
  const slow = device(30_000);
  await slow.ask(20, 20);
  const learned = slow.ahead();
  await slow.ask(6_000, 10);
  await slow.ask(10, 6_000);
  expect(slow.ahead()).toBe(learned);
});

test('a reply without a time and an impossible time change nothing', async () => {
  const told: number[] = [];
  const clock = createServerClock({
    now: () => START_MS,
    learned: (serverAheadMs) => told.push(serverAheadMs),
  });
  await clock.uploads(async () => ({ ok: true }))(undefined);
  await clock.uploads(async () => null)(undefined);
  await clock.uploads(async () => ({ serverTimeMs: 5_000 }))(undefined);
  await clock.queries(async () => [])(undefined);
  expect(told).toEqual([]);
});

test('a failed request still fails for whoever asked', async () => {
  const clock = createServerClock({ now: () => 0, learned: () => undefined });
  const ask = clock.queries(async () => {
    throw new Error('offline');
  });
  await expect(ask(undefined)).rejects.toThrow('offline');
});
