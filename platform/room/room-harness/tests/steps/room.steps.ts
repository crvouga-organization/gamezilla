import { expect } from 'bun:test';
import { expectInSync } from '@pkgs/room-root-harness-ts/expect-in-sync';
import type { RoomHarness } from '@pkgs/room-root-harness-ts/harness';
import {
  clientIds,
  connected,
  inSync,
} from '@pkgs/room-root-harness-ts/observations';
import {
  expectHashMatch,
  readRejection,
} from '@pkgs/room-root-harness-ts/read-state';
import {
  addClient,
  connect,
  crash,
  disconnect,
  restart,
} from '@pkgs/room-root-harness-ts/room-actions';
import type { RoomWorld } from './world';
import { Given, Then, When } from './world';

export const SECOND_MS = 1_000;

export async function openRoom(
  s: RoomWorld,
  people: readonly string[]
): Promise<void> {
  for (const id of people) {
    await s.apply(addClient, { id, identity: id });
  }
  await expectInSync(s);
}

export async function everyone(s: RoomWorld): Promise<readonly string[]> {
  return s.read(clientIds);
}

export async function settleEveryone(s: RoomWorld): Promise<void> {
  await s.until(allConnectedAndInSync, { stepMs: 25, maxMs: 15_000 });
  for (const id of await everyone(s)) {
    await expectHashMatch(s, id);
  }
}

async function allConnectedAndInSync(harness: RoomHarness): Promise<boolean> {
  const ids = connected(harness);
  return ids.length === harness.kit.clients.size && (await inSync(harness));
}

export async function expectToldThat(
  s: RoomWorld,
  id: string,
  reason: string
): Promise<void> {
  expect((await readRejection(s, id))?.reason).toBe(reason);
}

function roster(harness: RoomHarness): readonly string[] {
  return harness.kit.server.getRoster().map((entry) => entry.id);
}

Given(
  '{actor} and {actor} are in the room',
  async (w, a: string, b: string) => {
    await openRoom(w, [a, b]);
  }
);

Given(
  '{actor}, {actor} and {actor} are in the room',
  async (w, a: string, b: string, c: string) => {
    await openRoom(w, [a, b, c]);
  }
);

async function goOffline(w: RoomWorld, id: string): Promise<void> {
  await w.apply(disconnect, id);
}

Given("{actor}'s phone is offline", goOffline);
When("{actor}'s phone goes offline", goOffline);

When("{actor}'s phone comes back online", async (w, id: string) => {
  await w.apply(connect, id);
});

Given(
  "{actor}'s phone has been offline for {int} seconds",
  async (w, id: string, seconds: number) => {
    await w.apply(disconnect, id);
    await w.advanceTime(seconds * SECOND_MS);
  }
);

Given("{actor}'s app has closed unexpectedly", async (w, id: string) => {
  await w.apply(crash, id);
});

When('{actor} reopens the app', async (w, id: string) => {
  await w.apply(restart, id);
});

async function secondsPass(w: RoomWorld, seconds: number): Promise<void> {
  await w.advanceTime(seconds * SECOND_MS);
}

Given('{int} seconds have passed', secondsPass);
When('{int} seconds pass', secondsPass);

Then(
  'the room shows {actor} and {actor} present',
  async (w, a: string, b: string) => {
    expect([...(await w.read(roster))].sort()).toEqual([a, b].sort());
  }
);

Then('the room shows only {actor} present', async (w, id: string) => {
  expect(await w.read(roster)).toEqual([id]);
});
