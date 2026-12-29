import { expect } from 'bun:test';
import { multiplayerRefusalCode } from '@product/game-matchmaking-harness/multiplayer-commands';
import {
  findOffered,
  matchedGamesLeftShown,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { stopSeekingOpponent } from '@product/game-matchmaking-harness/opponent-seeking';
import {
  givenAdReward,
  givenStartedMatchedGames,
  startOfToday,
} from '@product/game-matchmaking-harness/started-matched-games';
import type { HarnessGame } from '@product/game-session-harness/harness-game';
import { Given, Then } from '@product/test-world-harness/define';
import {
  type HarnessWorld,
  rememberGuest,
} from '@product/test-world-harness/spec-world';
import { configureUsageLimits } from '@product/test-world-harness/usage-policy';
import { notWaiting, seeking } from './finding-an-opponent-world';
import { anotherGame, gameOf } from './game-world';
import { actingDevice, readyPeople } from './matched-game';

Given(
  '{actor} plays with a daily matched game allowance of 10 for guests and 15 for free accounts',
  async (w, actor: string) => {
    await w.s.apply(configureUsageLimits, actor, {
      matchedGames: { guest: 10, free: 15, paid: null },
    });
  }
);

async function started(
  w: HarnessWorld,
  actor: string,
  game: HarnessGame,
  args: { readonly count: number; readonly atMs: number }
): Promise<void> {
  await readyPeople(w, [actor]);
  await w.s.apply(givenStartedMatchedGames, actor, {
    count: args.count,
    fen: game.shared.registration.rules.initial(),
    atMs: args.atMs,
  });
}

async function today(w: HarnessWorld): Promise<number> {
  return w.s.read(startOfToday);
}

Given(
  '{actor} is a guest who has started {int} matched games today',
  async (w, actor: string, count: number) => {
    rememberGuest(w, actor);
    await started(w, actor, gameOf(w), { count, atMs: await today(w) });
  }
);
Given(
  '{actor} is a guest who has started {int} matched games of another game today',
  async (w, actor: string, count: number) => {
    rememberGuest(w, actor);
    await started(w, actor, anotherGame(w, 'matchmaking'), {
      count,
      atMs: await today(w),
    });
  }
);
Given(
  '{actor} is a guest who started {int} matched games before today',
  async (w, actor: string, count: number) => {
    rememberGuest(w, actor);
    await started(w, actor, gameOf(w), {
      count,
      atMs: (await today(w)) - 1,
    });
  }
);
Given(
  '{actor} has a free account that started {int} matched games today',
  async (w, actor: string, count: number) => {
    await started(w, actor, gameOf(w), { count, atMs: await today(w) });
  }
);

Then(
  "{actor} is told no new matched game can start because today's matched game allowance is used",
  async (w, actor: string) => {
    expect(
      await w.s.until(
        (s) => multiplayerRefusalCode(s, actingDevice(w, actor)),
        { pred: (code) => code !== null }
      )
    ).toBe('quota_exhausted');
  }
);

Given('{actor} has stopped seeking an opponent', async (w, actor: string) => {
  await seeking(w, actor);
  await w.s.apply(stopSeekingOpponent, actor);
  await notWaiting(w, actor);
});

Then(
  '{actor} can read that {int} matched games remain today',
  async (w, actor: string, left: number) => {
    expect(
      await w.s.until((s) => matchedGamesLeftShown(s, actor), {
        pred: (shown) => shown !== null,
      })
    ).toBe(left);
  }
);
Then(
  '{actor} is not shown how many matched games remain today',
  async (w, actor: string) => {
    await w.s.until((s) => findOffered(s, actor), { pred: Boolean });
    expect(await w.s.read(matchedGamesLeftShown, actor)).toBeNull();
  }
);

Given(
  '{actor} has three matched game credits from today',
  async (w, actor: string) => {
    await w.s.apply(givenAdReward, actor, await today(w));
  }
);
Given(
  '{actor} has three matched game credits from just before today',
  async (w, actor: string) => {
    await w.s.apply(givenAdReward, actor, (await today(w)) - 1);
  }
);
