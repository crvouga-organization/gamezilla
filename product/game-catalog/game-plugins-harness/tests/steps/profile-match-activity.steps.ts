import { expect } from 'bun:test';
import { expectPersonScreen } from '@product/friends-harness/known-person-view';
import { profileMatchActivity } from '@product/game-matchmaking-harness/profile-match-activity';
import {
  openProfileAddress,
  pressProfileControl,
} from '@product/profile-harness/profile-direct-open';
import { Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { gameOf } from './game-world';

When('{actor} opens their profile after playing', async (w, actor: string) => {
  await w.s.apply(openProfileAddress, actor, '/profile');
});

async function profileMatches(w: HarnessWorld, actor: string) {
  await w.s.apply(pressProfileControl, actor, 'profile-tabs-matches');
}

type Figures = {
  readonly finished: number;
  readonly won: number;
  readonly drawn: number;
};

async function seesFigures(
  w: HarnessWorld,
  actor: string,
  { finished, won, drawn }: Figures
) {
  await profileMatches(w, actor);
  const shown = await w.s.until((s) => profileMatchActivity(s, actor), {
    pred: (result) => result.finished !== null || result.empty,
  });
  if (finished + won + drawn === 0) {
    expect(shown.empty).toBe(true);
    expect(shown.finished).toBeNull();
    return;
  }
  expect(shown.finished?.trim()).toMatch(
    new RegExp(`Finished\\s*${finished}$`)
  );
  expect(shown.won?.trim()).toMatch(new RegExp(`Wins\\s*${won}$`));
  expect(shown.drawn?.trim()).toMatch(new RegExp(`Draws\\s*${drawn}$`));
}

Then(
  '{actor} sees {int} finished game(s), {int} win(s) and {int} draw(s) on the profile',
  async (
    w,
    ...[actor, finished, won, drawn]: [string, number, number, number]
  ) => seesFigures(w, actor, { finished, won, drawn })
);
Then(
  "{actor} sees {int} finished game(s), {int} win(s) and {int} draw(s) on {actor}'s profile",
  async (
    w,
    ...[actor, finished, won, drawn, owner]: [
      string,
      number,
      number,
      number,
      string,
    ]
  ) => {
    await w.s.read(expectPersonScreen, actor, owner);
    await seesFigures(w, actor, { finished, won, drawn });
  }
);
async function seesRecentWin(w: HarnessWorld, actor: string) {
  await profileMatches(w, actor);
  const shown = await w.s.read(profileMatchActivity, actor);
  expect(shown.feed?.toLowerCase()).toContain(gameOf(w).label.toLowerCase());
  expect(shown.feed).toContain('Won');
}
Then('{actor} sees a win in recent matched game activity', seesRecentWin);
Then(
  '{actor} sees {int} finished game(s), {int} win(s) and {int} draw(s) on the profile, with a win in recent matched game activity',
  async (
    w,
    ...[actor, finished, won, drawn]: [string, number, number, number]
  ) => {
    await seesFigures(w, actor, { finished, won, drawn });
    await seesRecentWin(w, actor);
  }
);
Then(
  '{actor} sees no recent matched game activity',
  async (w, actor: string) => {
    await profileMatches(w, actor);
    const shown = await w.s.read(profileMatchActivity, actor);
    expect(shown.feed).toBeNull();
    expect(shown.empty).toBe(true);
  }
);
