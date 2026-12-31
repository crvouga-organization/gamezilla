import { expect } from 'bun:test';
import {
  gameCommand,
  matchedGameOf,
  move,
  ownerOf,
  pairOf,
  sameBoards,
} from '@product/game-matchmaking-harness/matched-game-world';
import { setMultiplayerConnection } from '@product/game-matchmaking-harness/multiplayer-connection';
import { multiplayerView } from '@product/game-matchmaking-harness/multiplayer-reads';
import { passMultiplayerTime } from '@product/game-matchmaking-harness/multiplayer-time';
import { matchPresence } from '@product/game-matchmaking-shared/match-presence';
import { matchRoomTopic } from '@product/game-matchmaking-shared/match-room';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { present } from '../present-value';
import { nextVictoryMove, told } from './matched-game';
import { deviceOffline } from './matched-game-connection';

const SECOND_MS = 1_000;
const NOTICED_MS = 30_000;

async function untilConnected(
  w: HarnessWorld,
  actor: string,
  here: boolean
): Promise<number> {
  const game = await matchedGameOf(w, actor);
  const person = await ownerOf(w, actor);
  const seen = await w.s.until(
    async (s) =>
      matchPresence(
        await s.harness.roomNode.services.read(matchRoomTopic(game.id))
      )[person] ?? null,
    { pred: (entry) => entry?.here === here, maxMs: NOTICED_MS }
  );
  return present(seen, `when ${actor} came or went`).since;
}

async function bothThere(w: HarnessWorld): Promise<void> {
  for (const actor of pairOf(w)) {
    const game = await matchedGameOf(w, actor);
    const person = await ownerOf(w, actor);
    await w.s.until(
      (s) =>
        s.harness.roomNode
          .inspect(matchRoomTopic(game.id))
          ?.roster.some((entry) => entry.id === person) ?? false,
      { pred: (here) => here, maxMs: NOTICED_MS }
    );
  }
}

async function waitUntil(w: HarnessWorld, atMs: number): Promise<void> {
  const now = await w.s.read((s) => s.harness.clock.now());
  await w.s.apply(passMultiplayerTime, Math.max(0, atMs - now));
}

Given(
  '{actor} has been away from the matched game for {int} seconds',
  async (w, actor: string, seconds: number) => {
    await bothThere(w);
    await deviceOffline(w, actor);
    const since = await untilConnected(w, actor, false);
    await waitUntil(w, since + seconds * SECOND_MS);
  }
);
Given(
  'an interruption has kept both people away from the matched game for {int} seconds',
  async (w, seconds: number) => {
    await bothThere(w);
    let since = 0;
    for (const person of pairOf(w)) await deviceOffline(w, person);
    for (const person of pairOf(w))
      since = Math.max(since, await untilConnected(w, person, false));
    await waitUntil(w, since + seconds * SECOND_MS);
  }
);
Given('{actor} is back in the matched game', async (w, actor: string) => {
  await w.s.apply(setMultiplayerConnection, actor, true);
  await untilConnected(w, actor, true);
});
Given('{actor} has made her move', async (w, actor: string) => {
  const game = await matchedGameOf(w, actor);
  const reply = await move(w, actor, nextVictoryMove(w, game.revision));
  expect(reply.result.ok).toBe(true);
  const [first, second] = pairOf(w);
  await sameBoards(w, first, second, (seen) => seen.revision > game.revision);
});
Given('{int} seconds have passed in the matched game', (w, seconds: number) =>
  w.s.apply(passMultiplayerTime, seconds * SECOND_MS)
);

When('{actor} claims the win of the matched game', async (w, actor: string) => {
  await gameCommand(w, actor, 'claimMultiplayerWin');
});

Then(
  '{actor} sees {actor} lost the matched game by staying away',
  async (w, winner: string, loser: string) => {
    const owner = await ownerOf(w, winner);
    const game = present(
      await w.s.until(async (s) => (await multiplayerView(s, winner)).game, {
        pred: (seen) => seen !== null && seen.outcome !== 'ongoing',
      }),
      `${winner}'s finished game`
    );
    expect([game.white_id, game.black_id].toSorted()).toEqual(
      [owner, await ownerOf(w, loser)].toSorted()
    );
    expect(game.outcome).toBe(game.white_id === owner ? 'white' : 'black');
    expect(game.reason).toBe('opponent stayed away');
  }
);
Then('{actor} is told her opponent may still return', (w, actor: string) =>
  told(w, actor, 'CHESS_OPPONENT_MAY_RETURN')
);
Then('the matched game is not over for {actor}', async (w, actor: string) => {
  expect((await matchedGameOf(w, actor)).outcome).toBe('ongoing');
});
