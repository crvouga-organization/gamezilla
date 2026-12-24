import { expect } from 'bun:test';
import {
  matchedGameOf,
  sameBoards,
} from '@product/game-matchmaking-harness/matched-game-world';
import { multiplayerSpaceId } from '@product/game-matchmaking-harness/multiplayer-spaces';
import { openFindingAnOpponent } from '@product/game-matchmaking-harness/opponent-seeking';
import { joinViaLink } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { returnToTabs } from '@product/test-world-harness/auth-actions';
import { Given, Then } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { sameSearch, seeking } from './finding-an-opponent-world';
import { gameOf } from './game-world';
import { otherDevice, pairedAt, readyPeople, seenOn } from './matched-game';
import { pairedGame } from './paired-game';

function searchDevice(w: HarnessWorld, actor: string): string {
  return String(w.memo.get(`finding-an-opponent:search-on:${actor}`) ?? actor);
}

Given(
  '{actor} is hosting a space and seeking an opponent for the game',
  async (w, actor: string) => {
    await seeking(w, actor);
    expect(await w.s.read(multiplayerSpaceId, actor)).not.toBeNull();
  }
);
Given(
  "{actor}'s other device is in {actor}'s space",
  async (w, actor: string, host: string) => {
    await readyPeople(w, [host]);
    await w.s.apply(openFindingAnOpponent, host, gameOf(w).shared.id);
    const device = await otherDevice(w, actor);
    await w.s.apply(returnToTabs, device);
    const link = await w.s.read(readSpaceLink, host);
    if (link === null) throw new Error(`${host} has no space`);
    await w.s.apply(joinViaLink, device, link);
    w.memo.set(`finding-an-opponent:search-on:${actor}`, device);
  }
);
Given(
  '{actor} and {actor} have a matched game in different spaces',
  async (w, first: string, second: string) => {
    await pairedAt(w, first, second);
    for (const person of [first, second])
      await w.s.apply(openFindingAnOpponent, person, gameOf(w).shared.id);
  }
);

Then('{actor} sees her same search on that device', (w, actor: string) =>
  sameSearch(w, seenOn(w, actor))
);
Then('{actor} is still waiting with her same search', (w, actor: string) =>
  sameSearch(w, searchDevice(w, actor))
);
Then(
  '{actor} sees the same matched game and board on that device',
  async (w, actor: string) => {
    const device = seenOn(w, actor);
    const paired = pairedGame(w);
    expect((await sameBoards(w, actor, device)).id).toBe(paired.id);
    expect(await matchedGameOf(w, device)).toEqual(
      await matchedGameOf(w, actor)
    );
  }
);
