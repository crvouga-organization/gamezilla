import { expect } from 'bun:test';
import { ownerOf } from '@product/game-matchmaking-harness/matched-game-world';
import { multiplayerText } from '@product/game-matchmaking-harness/multiplayer-reads';
import {
  shownEmptyMatchLeaderboard,
  shownLeaderboardChoice,
  shownMatchStanding,
} from '@product/game-matchmaking-harness/profile-match-leaderboard';
import { matchChoiceOf } from '@product/game-matchmaking-shared/match-choice';
import { pressProfileControl } from '@product/profile-harness/profile-direct-open';
import { Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { present } from '../present-value';
import { timeControlFor } from './matched-game';

async function profileStats(w: HarnessWorld, viewer: string) {
  await w.s.apply(pressProfileControl, viewer, 'profile-tabs-stats');
}

Then(
  '{actor} sees {actor} in place {int} with {int} win(s) on the matched game leaderboard',
  async (
    w,
    ...[viewer, player, rank, wins]: [string, string, number, number]
  ) => {
    const person = await ownerOf(w, player);
    await profileStats(w, viewer);
    const shown = await w.s.until(
      (s) => shownMatchStanding(s, viewer, person),
      {
        pred: (text) => text !== null,
      }
    );
    expect(shown).toStartWith(`#${rank}`);
    expect(shown).toEndWith(`${wins} ${wins === 1 ? 'win' : 'wins'}`);
  }
);

Then(
  '{actor} sees no places on the matched game leaderboard',
  async (w, viewer: string) => {
    await profileStats(w, viewer);
    const empty = await w.s.until(
      (s) => shownEmptyMatchLeaderboard(s, viewer),
      {
        pred: (text) => text !== null,
      }
    );
    expect(empty).toContain('Finish a rated game');
  }
);

Then(
  '{actor} sees no choice of game on the matched game leaderboard',
  async (w, viewer: string) => {
    await profileStats(w, viewer);
    expect(await w.s.read(shownLeaderboardChoice, viewer)).toBeNull();
  }
);

async function chooseRatingBoard(w: HarnessWorld, viewer: string) {
  await profileStats(w, viewer);
  await w.s.apply(pressProfileControl, viewer, 'leaderboard-rating');
  const pool = present(
    matchChoiceOf(timeControlFor(w)),
    'match choice'
  ).ratingPool;
  await w.s.apply(pressProfileControl, viewer, 'rating-pool');
  await w.s.apply(pressProfileControl, viewer, `rating-pool-${pool}`);
}
When(
  '{actor} chooses the rating board for that matched game',
  chooseRatingBoard
);
When(
  '{actor} chooses everyone on the rating board for that matched game',
  async (w, viewer: string) => {
    await chooseRatingBoard(w, viewer);
    await w.s.apply(pressProfileControl, viewer, 'rating-everyone');
  }
);

async function placement(w: HarnessWorld, viewer: string) {
  return w.s.until((s) => multiplayerText(s, viewer, 'rating-placement'), {
    pred: (text) => text !== null,
  });
}

Then(
  '{actor} sees provisional progress without a place on the friends rating leaderboard',
  async (w, viewer: string) => {
    const shown = await placement(w, viewer);
    expect(shown).toContain('Provisional');
    expect(shown).toContain('1 of 12 rated games');
    expect(shown).not.toContain('#');
  }
);

When(
  '{actor} chooses everyone on the rating leaderboard',
  async (w, viewer: string) => {
    await w.s.apply(pressProfileControl, viewer, 'rating-everyone');
  }
);

Then(
  '{actor} sees no rated games towards a public place',
  async (w, viewer: string) => {
    expect(await placement(w, viewer)).toContain('0 of 12 rated games');
  }
);

Then(
  '{actor} sees her first place among friends with a settled rating',
  async (w, viewer: string) => {
    const shown = await placement(w, viewer);
    expect(shown).toContain('#1');
    expect(shown).not.toContain('Provisional');
  }
);
