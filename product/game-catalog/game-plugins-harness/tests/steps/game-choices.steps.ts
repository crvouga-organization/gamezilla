import { expect } from 'bun:test';
import {
  answerGameBack,
  gameBackOffered,
  goBackInGame,
  offeredGameChoices,
  openGameChoice,
  pickGame,
  SHARED_GAME_CHOICES,
  showsGameScreen,
} from '@product/game-session-harness/game-navigation';
import {
  joinFromPrompt,
  openSpaceLink,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { gameOf } from './game-world';

const SECOND_MS = 1000;

async function pickedGame(w: HarnessWorld, host: string, guest: string) {
  await w.s.apply(startSpace, host);
  const link = await w.s.read(readSpaceLink, host);
  if (link === null) throw new Error(`${host} has no space`);
  await w.s.apply(openSpaceLink, guest, link);
  await w.s.apply(joinFromPrompt, guest);
  await w.s.apply(pickGame, host, gameOf(w).shared.id);
  await w.s.until((s) => offeredGameChoices(s, guest), {
    pred: (offered) =>
      SHARED_GAME_CHOICES.every((choice) => offered.includes(choice)),
  });
}

Then(
  '{actor} and {actor} are offered separate choices to play a friend, play a bot, find an opponent and see game history',
  async (w, a: string, b: string) => {
    for (const actor of [a, b])
      await w.s.until((s) => offeredGameChoices(s, actor), {
        maxMs: 15 * SECOND_MS,
        pred: (offered) =>
          SHARED_GAME_CHOICES.every((choice) => offered.includes(choice)),
      });
  }
);
Given(
  '{actor} has picked the game for the space {actor} joined',
  async (w, host: string, guest: string) => pickedGame(w, host, guest)
);
Given(
  '{actor} has opened the setup for playing a friend in the space {actor} joined',
  async (w, host: string, guest: string) => {
    await pickedGame(w, host, guest);
    await w.s.apply(openGameChoice, host, 'vs-human');
    await w.s.until((s) => showsGameScreen(s, guest, 'vs-human'), {
      pred: Boolean,
    });
  }
);
When(
  '{actor} opens the setup for playing a friend',
  async (w, actor: string) => {
    await w.s.apply(openGameChoice, actor, 'vs-human');
  }
);
When('{actor} opens the setup for playing a bot', async (w, actor: string) => {
  await w.s.apply(openGameChoice, actor, 'vs-bot');
});
When("{actor} goes back to the game's choices", async (w, actor: string) => {
  await w.s.apply(goBackInGame, actor);
  if ((await w.s.read(gameBackOffered, actor)) === 'Close game')
    await w.s.apply(answerGameBack, actor, 'confirm');
});
Then(
  '{actor} is offered a game against a bot with no table being set up',
  async (w, actor: string) => {
    const shown = await w.s.until(
      async (s) => {
        const ui = await actorUi(s, actor);
        return {
          botEntry: await ui.get('play-bots-mode').isVisible(),
          friendTable: await ui.get('game-session-mode').isVisible(),
          friendEntry: await ui.get('play-friend-mode').isVisible(),
        };
      },
      { pred: (seen) => seen.botEntry }
    );
    expect(shown).toEqual({
      botEntry: true,
      friendTable: false,
      friendEntry: false,
    });
  }
);
Then(
  '{actor} is shown the setup for playing a friend within {int} seconds',
  async (w, actor: string, seconds: number) => {
    expect(
      await w.s.until((s) => showsGameScreen(s, actor, 'vs-human'), {
        maxMs: seconds * SECOND_MS,
        pred: Boolean,
      })
    ).toBe(true);
  }
);
Then(
  "{actor} is shown the game's choices within {int} seconds",
  async (w, actor: string, seconds: number) => {
    expect(
      await w.s.until((s) => showsGameScreen(s, actor, null), {
        maxMs: seconds * SECOND_MS,
        pred: Boolean,
      })
    ).toBe(true);
  }
);

Then(
  '{actor} is told that {actor}, the host, starts the game',
  async (w, friend: string, host: string) => {
    const waiting = await w.s.until(
      async (s) => {
        const ui = await actorUi(s, friend);
        const row = ui.get('game-session-waiting-host');
        return (await row.isVisible()) ? row.text() : null;
      },
      { maxMs: 15 * SECOND_MS, pred: Boolean }
    );
    expect(waiting).toContain('Host');
    expect(waiting).toContain('Starts the game');
    const own = await w.s.read(actorUi, friend);
    expect(await own.get('game-session-waiting-you').isVisible()).toBe(true);
    const theirs = await w.s.read(actorUi, host);
    expect(await theirs.get('game-session-waiting').isVisible()).toBe(false);
  }
);
