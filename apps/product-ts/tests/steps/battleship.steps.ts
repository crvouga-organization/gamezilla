import { expect } from 'bun:test';
import { BATTLESHIP_PLAYABLE } from '@libs/battleship-harness-ts/battleship-playable';
import {
  battleshipFleetsSeenBeyondShots,
  expectRevealedFleets,
} from '@libs/runtime-harness-ts/battleship-journey';
import {
  observeGameJourney,
  playGameJourney,
} from '@libs/runtime-harness-ts/game-journey';
import { Then, When } from './define';

When('the team checks Battleship in this environment', async (w) => {
  const observations: Awaited<
    ReturnType<typeof battleshipFleetsSeenBeyondShots>
  >[] = [];
  const first = await playGameJourney(
    w.journey,
    BATTLESHIP_PLAYABLE,
    async () => {
      observations.push(await battleshipFleetsSeenBeyondShots(w.journey));
    }
  );
  w.memo.set('battleship-first', first);
  w.memo.set('battleship-visibility', observations);
});
Then(
  'two people can find each other and play Battleship to a victory they both see',
  async (w) => {
    const first = w.memo.get('battleship-first');
    if (typeof first !== 'boolean') throw new Error('Battleship did not start');
    await observeGameJourney(
      w.journey,
      BATTLESHIP_PLAYABLE,
      first ? 'host' : 'guest'
    );
    await expectRevealedFleets(w.journey);
  }
);
Then(
  "neither person saw the other's fleet beyond what their shots showed",
  (w) => {
    expect(w.memo.get('battleship-visibility')).toEqual(
      BATTLESHIP_PLAYABLE.fixtures.firstSideVictory.map(() => ({
        host: 0,
        guest: 0,
      }))
    );
  }
);
