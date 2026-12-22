import { expect } from 'bun:test';
import { pairOf } from '@libs/game-matchmaking-harness-ts/matched-game-world';
import { givenMultiplayerRating } from '@libs/game-matchmaking-harness-ts/multiplayer-fixtures';
import { tapMultiplayerControl } from '@libs/game-matchmaking-harness-ts/multiplayer-places';
import { shownMultiplayerText } from '@libs/game-matchmaking-harness-ts/multiplayer-reads';
import { openFindingAnOpponent } from '@libs/game-matchmaking-harness-ts/opponent-seeking';
import {
  PLAY_STAKES,
  type PlayStakes,
} from '@libs/game-matchmaking-shared-ts/game-state';
import { matchChoiceOf } from '@libs/game-matchmaking-shared-ts/match-choice';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { Given, Then, When } from '@libs/harness-ts/define';
import { backToTabs } from '@libs/harness-ts/shell-actions';
import type { HarnessWorld } from '@libs/harness-ts/spec-world';
import { present } from '../present-value';
import { gameOf } from './game-world';
import {
  firstMoves,
  pairedAt,
  readyPeople,
  timeControlFor,
} from './matched-game';

function stakesNamed(word: string): PlayStakes {
  return present(
    PLAY_STAKES.find((stakes) => stakes === word),
    `the stakes called ${word}`
  );
}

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
    await pairedAt(w, first, second, clock, [
      stakesNamed(asked),
      stakesNamed(answered),
    ]);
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
        .get(`multiplayer-stakes-${stakes}`)
        .attribute('aria-checked'),
    { pred: (checked) => checked === 'true' }
  );
  expect(chosen).toBe('true');
}

Then(
  '{actor} sees a {word} game suggested',
  (w, actor: string, stakes: string) =>
    suggested(w, actor, stakesNamed(stakes))
);
Then(
  '{actor} sees the result left her rating unchanged',
  async (w, actor: string) => {
    const said = await w.s.until(
      (s) => shownMultiplayerText(s, actor, 'multiplayer-casual-result'),
      { pred: (text) => text !== null && text.trim() !== '' }
    );
    expect(said?.trim()).toBe('Casual game, rating unchanged');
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
