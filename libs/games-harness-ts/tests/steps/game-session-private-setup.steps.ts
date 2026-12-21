import { expect } from 'bun:test';
import {
  arrangeGameSessionPrivateSetup,
  gameSessionPrivateSetupShown,
} from '@libs/game-session-harness-ts/game-session-private-setup';
import { readGameSessionScreen } from '@libs/game-session-harness-ts/game-session-screen';
import { gameSessionSetupReadySides } from '@libs/game-session-shared-ts/game-session-state';
import { restoreNetwork } from '@libs/harness-ts/actions';
import { Given, Then, When } from '@libs/harness-ts/define';
import { chosen, settingUp, toldOf } from './game-session-set-up-world';
import { setupGameSession, sideOf, view } from './game-world';
import { INCOMPLETE } from './private-setup-world';

const SECOND_MS = 1000;

Given(
  '{actor} and {actor} have started a game session awaiting both private setups',
  async (w, host: string, other: string) =>
    setupGameSession(w, {
      host,
      first: host,
      second: other,
      active: true,
      chooseSetups: false,
    })
);
Given(
  '{actor} is ready for a game session against a bot',
  async (w, host: string) =>
    setupGameSession(w, { ...settingUp(host, 'bot'), ready: true })
);
Given(
  '{actor} has started a rematch of her finished game session with {actor}',
  async (w, host: string, other: string) => {
    await setupGameSession(w, { host, first: host, second: other });
    await chosen(w, host, { operation: 'resign' });
    await chosen(w, host, { operation: 'rematch' });
    await chosen(w, host, { operation: 'ready' });
    await chosen(w, other, { operation: 'ready' });
    await chosen(w, host, { operation: 'start' });
    await w.s.apply(arrangeGameSessionPrivateSetup, host, null);
    await w.s.apply(arrangeGameSessionPrivateSetup, other, null);
  }
);

When(
  '{actor} and {actor} start the rematch game session',
  async (w, host: string, other: string) => {
    await chosen(w, host, { operation: 'ready' });
    await chosen(w, other, { operation: 'ready' });
    await chosen(w, host, { operation: 'start' });
  }
);

Then(
  '{actor} has not confirmed his/her private setup',
  async (w, actor: string) => {
    const side = await sideOf(w, actor);
    const game = (await view(w, actor)).current;
    expect(game ? gameSessionSetupReadySides(game) : []).not.toContain(side);
  }
);
Then(
  '{actor} is told every side must choose a private setup first',
  async (w, actor: string) =>
    toldOf(w, actor, 'every side chooses a setup first')
);
Then(
  '{actor} sees his/her change to his/her private setup',
  async (w, actor: string) => {
    const shown = await w.s.read(gameSessionPrivateSetupShown, actor);
    expect(shown.arranged).toBe(String(w.memo.get('private-setup:change')));
  }
);
Then(
  'neither person has a private setup in the new game session',
  async (w) => {
    for (const person of ['alice', 'bob']) {
      const shown = await w.s.read(gameSessionPrivateSetupShown, person);
      expect(shown).toEqual({ arranged: '', own: null, status: INCOMPLETE });
    }
  }
);
Then(
  '{actor} does not see {actor} is ready until the connection comes back',
  async (w, viewer: string, person: string) => {
    const side = await sideOf(w, person);
    await w.s.advanceTime(5 * SECOND_MS);
    const before = (await w.s.read(readGameSessionScreen, viewer))?.current;
    expect(before ? gameSessionSetupReadySides(before) : []).not.toContain(
      side
    );
    await w.s.apply(restoreNetwork);
    await w.s.until((s) => readGameSessionScreen(s, viewer), {
      pred: (screen) =>
        screen?.current != null &&
        gameSessionSetupReadySides(screen.current).includes(side),
      maxMs: 5 * SECOND_MS,
    });
  }
);
Then(
  "{actor}'s move shows no result until the connection comes back",
  async (w, actor: string) => {
    await w.s.advanceTime(5 * SECOND_MS);
    const seen = await view(w, actor);
    expect(seen.current?.moves).toEqual([]);
    expect(seen.error).toBe('');
  }
);
Then('the bot has not replied', async (w) => {
  expect((await view(w)).current?.moves).toEqual([]);
});
