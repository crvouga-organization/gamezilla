import { expect } from 'bun:test';
import { pairOf } from '@product/game-matchmaking-harness/matched-game-world';
import {
  givenMultiplayerRating,
  givenSearchForStakes,
} from '@product/game-matchmaking-harness/multiplayer-fixtures';
import { tapMultiplayerControl } from '@product/game-matchmaking-harness/multiplayer-places';
import { shownMultiplayerText } from '@product/game-matchmaking-harness/multiplayer-reads';
import { openFindingAnOpponent } from '@product/game-matchmaking-harness/opponent-seeking';
import {
  matchChoiceOf,
  PLAY_STAKES,
  type PlayStakes,
} from '@product/game-matchmaking-shared/match-choice';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { present } from '../present-value';
import { gameOf } from './game-world';
import {
  firstMoves,
  pairedFor,
  readyPeople,
  timeControlFor,
} from './matched-game';
import { pairUp } from './matched-game-pairing';

function stakesNamed(word: string): PlayStakes {
  return present(
    PLAY_STAKES.find((stakes) => stakes === word),
    `the stakes called ${word}`
  );
}

Given(
  '{actor} seeks a {word} game at {word}',
  async (w, actor: string, stakes: string, clock: string) => {
    await readyPeople(w, [actor]);
    await w.s.apply(
      givenSearchForStakes,
      actor,
      timeControlFor(w, clock),
      stakesNamed(stakes)
    );
    await w.s.apply(openFindingAnOpponent, actor, gameOf(w).shared.id);
  }
);
When('the search widens to the full rating range', (w) => pairUp(w));
Then(
  '{actor} sees a {word} search',
  async (w, actor: string, stakes: string) => {
    const shown = await w.s.read(
      shownMultiplayerText,
      actor,
      'multiplayer-stakes-shown'
    );
    expect(shown?.trim().toLowerCase()).toBe(stakesNamed(stakes));
  }
);

Given(
  '{actor}, seeking a {word} {word} game, is paired with {actor}, seeking a {word} game, after their first moves',
  async (
    w,
    ...[first, asked, clock, second, answered]: [
      string,
      string,
      string,
      string,
      string,
    ]
  ) => {
    await pairedFor(w, {
      first,
      second,
      clock,
      stakes: [stakesNamed(asked), stakesNamed(answered)],
    });
    await firstMoves(w);
  }
);
Given(
  '{actor} has finished {int} matched games at blitz',
  async (w, actor: string, games: number) => {
    await readyPeople(w, [actor]);
    if (games === 0) return;
    const pool = present(
      matchChoiceOf(timeControlFor(w, '5+0')),
      'the blitz clock'
    ).ratingPool;
    await w.s.apply(givenMultiplayerRating, actor, pool, {
      rating: 1500,
      games,
    });
  }
);
Given(
  '{actor} has chosen a {word} game',
  async (w, actor: string, asked: string) => {
    await w.s.apply(openFindingAnOpponent, actor, gameOf(w).shared.id);
    await w.s.read((s) =>
      tapMultiplayerControl(
        s,
        actor,
        `multiplayer-stakes-${stakesNamed(asked)}`
      )
    );
    await suggested(w, actor, stakesNamed(asked));
  }
);

When('{actor} comes back to finding an opponent', async (w, actor: string) => {
  await w.s.apply(backToTabs, actor);
  await w.s.apply(openFindingAnOpponent, actor, gameOf(w).shared.id);
});

async function suggested(w: HarnessWorld, actor: string, stakes: PlayStakes) {
  const chosen = await w.s.until(
    async (s) =>
      (await actorUi(s, actor))
        .get('multiplayer-stakes')
        .attribute('data-value'),
    { pred: (checked) => checked === stakes }
  );
  expect(chosen).toBe(stakes);
}

Then(
  '{actor} sees a {word} game suggested',
  (w, actor: string, stakes: string) => suggested(w, actor, stakesNamed(stakes))
);
Then(
  '{actor} sees the result left her rating unchanged',
  async (w, actor: string) => {
    const said = await w.s.until(
      (s) => shownMultiplayerText(s, actor, 'multiplayer-casual-result'),
      { pred: (text) => text !== null && text.trim() !== '' }
    );
    expect(said?.trim()).toBe('Casual game, rating unchanged.');
    expect(
      await w.s.read(shownMultiplayerText, actor, 'multiplayer-rating-change')
    ).toBeNull();
  }
);
Then(
  'both people see their matched game is {word}',
  async (w, stakes: string) => {
    for (const person of pairOf(w)) {
      const shown = await w.s.until(
        (s) => shownMultiplayerText(s, person, 'multiplayer-stakes-shown'),
        { pred: (text) => text?.trim().toLowerCase() === stakesNamed(stakes) }
      );
      expect(shown?.trim().toLowerCase()).toBe(stakesNamed(stakes));
    }
  }
);
