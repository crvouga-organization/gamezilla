import { expect } from 'bun:test';
import { bothBoards } from '@product/game-matchmaking-harness/matched-game-world';
import { passMultiplayerTime } from '@product/game-matchmaking-harness/multiplayer-time';
import { Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const SECOND_MS = 1000;

function passing(w: HarnessWorld, seconds: number) {
  return w.s.apply(passMultiplayerTime, seconds * SECOND_MS);
}

Then('the multiplayer game is still unfinished', async (w) => {
  expect((await bothBoards(w)).outcome).toBe('ongoing');
});

When('one second passes in multiplayer chess', (w) => passing(w, 1));
