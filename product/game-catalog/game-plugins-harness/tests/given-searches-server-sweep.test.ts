import { expect, test } from 'bun:test';
import {
  awaitGameMatch,
  givenOpponentSearch,
} from '@product/game-matchmaking-harness/multiplayer-fixtures';
import { waitingSearchCount } from '@product/game-matchmaking-harness/multiplayer-reads';
import { passMultiplayerTime } from '@product/game-matchmaking-harness/multiplayer-time';
import { givenGameSpace } from '@product/game-matchmaking-harness/opponent-seeking';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openConformanceHarness } from './conformance-world';

// regression: server-matches-before-the-scenario
test("the server's timed sweep leaves the searches of a scenario to the scenario", async () => {
  await using s = await openConformanceHarness();
  for (const person of ['alice', 'bob']) {
    await s.apply(signInWithGoogle, person);
    await s.apply(givenGameSpace, person);
    await s.apply(givenOpponentSearch, person, '5+0');
  }
  await s.apply(passMultiplayerTime, 1000);
  expect(await s.read(waitingSearchCount)).toBe(2);
  await s.apply(awaitGameMatch, 'alice', 'bob', true);
  expect(await s.read(waitingSearchCount)).toBe(0);
}, 120_000);
