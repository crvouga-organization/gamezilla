import { expect } from 'bun:test';
import {
  AddOne,
  readTally,
  TakeOne,
} from '@pkgs/room-root-harness-ts/game-room';
import type { RoomHarness } from '@pkgs/room-root-harness-ts/harness';
import { readClient, readServer } from '@pkgs/room-root-harness-ts/read-state';
import {
  disconnect,
  dispatch,
  resumeNetwork,
  serverRestart,
} from '@pkgs/room-root-harness-ts/room-actions';
import { interruptedRoomChange } from '../interrupted-room-change';
import { everyone, SECOND_MS, settleEveryone } from './room.steps';
import type { RoomWorld } from './world';
import { Given, Then, When } from './world';

const STILL_FOR_MS = 5 * SECOND_MS;

async function addOne(w: RoomWorld, id: string): Promise<void> {
  await w.apply(dispatch, { clientId: id, payload: AddOne({}) });
}

function tallyShownTo(id: string) {
  return (harness: RoomHarness): number | null => {
    const device = harness.kit.clients.get(id);
    if (device === undefined || device.isCrashed()) return null;
    return readTally(device.snapshot());
  };
}

When('{actor} adds one to the tally', addOne);

When('{actor} takes one off the tally', async (w, id: string) => {
  await w.apply(dispatch, { clientId: id, payload: TakeOne({}) });
});

Given('{actor} has added one to the tally', async (w, id: string) => {
  await addOne(w, id);
  await settleEveryone(w);
});

Given(
  '{actor} has added one to the tally {int} times',
  async (w, id: string, times: number) => {
    for (let i = 0; i < times; i += 1) await addOne(w, id);
    await settleEveryone(w);
    expect(readTally(await readServer(w))).toBe(times);
  }
);

Given(
  '{actor} has added one to the tally while offline',
  async (w, id: string) => {
    await w.apply(disconnect, id);
    await addOne(w, id);
  }
);

Given(
  '{actor} has added one while the room became unavailable',
  async (w, id: string) => {
    await interruptedRoomChange(w, id, AddOne({}));
  }
);

async function availableAgain(w: RoomWorld): Promise<void> {
  await w.apply(serverRestart);
  for (const id of await everyone(w)) await w.apply(resumeNetwork, id);
  await settleEveryone(w);
}

When('the room is available again', availableAgain);

Then(
  '{actor} (still )sees a tally of {int}',
  async (w, id: string, n: number) => {
    await w.never(tallyShownTo(id), {
      forMs: STILL_FOR_MS,
      pred: (shown) => shown !== n,
    });
  }
);

Then('everyone (still )sees a tally of {int}', async (w, n: number) => {
  await settleEveryone(w);
  expect(readTally(await readServer(w))).toBe(n);
  for (const id of await everyone(w)) {
    expect(readTally(await readClient(w, id))).toBe(n);
  }
});
