import { expect } from 'bun:test';
import {
  ClaimRoom,
  REFUSAL,
  readOwner,
  readTurnedAway,
  TurnAway,
} from '@pkgs/room-root-harness-ts/game-room';
import { readClient, readServer } from '@pkgs/room-root-harness-ts/read-state';
import { dispatch } from '@pkgs/room-root-harness-ts/room-actions';
import { everyone, expectToldThat, settleEveryone } from './room.steps';
import type { RoomWorld } from './world';
import { Given, Then, When } from './world';

async function claim(w: RoomWorld, id: string): Promise<void> {
  await w.apply(dispatch, { clientId: id, payload: ClaimRoom({}) });
}

async function turnAway(
  w: RoomWorld,
  id: string,
  person: string
): Promise<void> {
  await w.apply(dispatch, {
    clientId: id,
    payload: TurnAway({ person }),
  });
}

Given('nobody owns the room', async (w) => {
  expect(readOwner(await readServer(w))).toBeNull();
});

Given('{actor} owns the room', async (w, id: string) => {
  await claim(w, id);
  await settleEveryone(w);
  expect(readOwner(await readServer(w))).toBe(id);
});

Given(
  '{actor} has turned {actor} away',
  async (w, id: string, person: string) => {
    await claim(w, id);
    await turnAway(w, id, person);
    await settleEveryone(w);
    expect(readTurnedAway(await readServer(w))).toContain(person);
  }
);

When('{actor} claims the room', claim);

When('{actor} turns {actor} away', turnAway);

Then(
  'everyone (still )sees that {actor} owns the room',
  async (w, id: string) => {
    await settleEveryone(w);
    expect(readOwner(await readServer(w))).toBe(id);
    for (const person of await everyone(w)) {
      expect(readOwner(await readClient(w, person))).toBe(id);
    }
  }
);

Then('everyone sees that {actor} is turned away', async (w, id: string) => {
  await settleEveryone(w);
  expect(readTurnedAway(await readServer(w))).toContain(id);
  for (const person of await everyone(w)) {
    expect(readTurnedAway(await readClient(w, person))).toContain(id);
  }
});

Then('{actor} is told the room already has an owner', async (w, id: string) => {
  await expectToldThat(w, id, REFUSAL.alreadyOwned);
});

Then(
  '{actor} is told only the owner can turn someone away',
  async (w, id: string) => {
    await expectToldThat(w, id, REFUSAL.onlyTheOwner);
  }
);

Then(
  '{actor} is told the owner cannot turn themselves away',
  async (w, id: string) => {
    await expectToldThat(w, id, REFUSAL.ownerStays);
  }
);

Then('{actor} is told they have been turned away', async (w, id: string) => {
  await expectToldThat(w, id, REFUSAL.turnedAway);
});
