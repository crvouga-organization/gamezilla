import { expect } from 'bun:test';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { backToTabs, openAccount } from '@product/test-world-harness/shell-actions';
import { grantOperatorPermissions } from '@product/observatory-actions-harness/operator-access-actions';
import {
  emailOf,
  openPersonApp,
  watchEndedShown,
  watchedPlace,
  watchedScreen,
  watchLive,
  watchPageText,
} from '@product/observatory-actions-harness/user-observatory-actions';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { searchUsername } from '@product/search-harness/search-actions';
import { syntheticGameView } from '@product/synthetic-population-harness/synthetic-game-actions';
import { givenSyntheticUser } from '@product/synthetic-population-harness/synthetic-user-fixtures';

const SECOND_MS = 1_000;
const MINUTE_MS = 60_000;
type WatchedGame = [Actor, string, string, string, number];
const SEARCHED = 'observatory:searched-for';
const WATCH_PERMISSIONS = [
  PERMISSION.observatoryView,
  PERMISSION.observatoryWatch,
] as const;

Given(
  '{actor} is watching {actor} live',
  async (w, watcher: Actor, target: Actor) => {
    await w.s.apply(signInWithGoogle, watcher);
    await w.s.apply(grantOperatorPermissions, watcher, WATCH_PERMISSIONS);
    await w.s.apply(openPersonApp, target);
    await w.s.apply(watchLive, watcher, target);
  }
);
Given(
  '{actor} is watching the Synthetic User {string} live',
  async (w, watcher: Actor, name: string) => {
    await w.s.apply(signInWithGoogle, watcher);
    await w.s.apply(grantOperatorPermissions, watcher, WATCH_PERMISSIONS);
    await w.s.apply(givenSyntheticUser, name, false);
    await w.s.apply(watchLive, watcher, name);
  }
);

When('{actor} looks at his sign-in methods', async (w, actor: Actor) => {
  await w.s.apply(openAccount, actor);
});
When('{actor} searches for {string}', async (w, actor: Actor, text: string) => {
  w.memo.set(SEARCHED, text);
  await w.s.apply(backToTabs, actor);
  await w.s.apply(searchUsername, actor, text);
});
When(
  '{actor} watches {actor} live',
  async (w, watcher: Actor, target: Actor) => {
    await w.s.apply(watchLive, watcher, target);
  }
);
When(
  '{actor} watches {string} live',
  async (w, watcher: Actor, name: string) => {
    await w.s.apply(watchLive, watcher, name);
  }
);

Then(
  "{actor} sees Bob's place in the app within {int} seconds",
  async (w, watcher: Actor, seconds: number) => {
    await w.s.until((s) => watchedPlace(s, watcher), {
      pred: (place) => place !== null && place.length > 0,
      maxMs: seconds * SECOND_MS,
    });
    expect(await w.s.read(watchedScreen, watcher)).toBeNull();
  }
);
Then(
  "{actor} sees Bob's place in the app is Settings within {int} seconds",
  async (w, watcher: Actor, seconds: number) => {
    await w.s.until((s) => watchedPlace(s, watcher), {
      pred: (place) => place?.includes('Settings') === true,
      maxMs: seconds * SECOND_MS,
    });
  }
);
Then(
  "{actor} sees Bob's place in the app is people search within {int} seconds",
  async (w, watcher: Actor, seconds: number) => {
    await w.s.until((s) => watchedPlace(s, watcher), {
      pred: (place) => place?.includes('People search') === true,
      maxMs: seconds * SECOND_MS,
    });
  }
);
Then(
  "{actor} sees Bob's place in the app is his sign-in methods within {int} seconds",
  async (w, watcher: Actor, seconds: number) => {
    await w.s.until((s) => watchedPlace(s, watcher), {
      pred: (place) => place?.includes('Sign-in methods') === true,
      maxMs: seconds * SECOND_MS,
    });
  }
);
Then(
  "{actor} sees {string}'s ongoing {string} game as {string} sees it within {int} seconds",
  async (w, ...[watcher, name, game, perspective, seconds]: WatchedGame) => {
    expect(perspective).toBe(name);
    expect(w.memo.get(`ongoingGame:${name}`)).toBe(game);
    const own = await w.s.read(syntheticGameView, perspective.toLowerCase());
    expect(own.gameId).toBeTruthy();
    expect(own.position).toBeTruthy();
    expect(own.outcome).toBe('ongoing');
    await w.s.until((s) => watchedScreen(s, watcher), {
      pred: (screen) =>
        screen?.includes(`data-game-id="${own.gameId}"`) === true &&
        screen.includes(`data-fen="${own.position}"`),
      maxMs: seconds * SECOND_MS,
    });
  }
);
Then(
  "{actor} does not see Carol's place in the app",
  async (w, watcher: Actor) => {
    expect(await w.s.read(watchedPlace, watcher)).toBeNull();
    expect(await w.s.read(watchedScreen, watcher)).toBeNull();
  }
);
Then(
  "{actor} cannot see the email address of {actor}'s Google sign-in method",
  async (w, watcher: Actor, person: Actor) => {
    expect(await w.s.read(watchedScreen, watcher)).toBeNull();
    const screen = await w.s.read(watchPageText, watcher);
    expect(screen).toContain('Sign-in methods');
    expect(screen).not.toContain(await w.s.read(emailOf, person));
  }
);
Then('{actor} cannot see what Bob searched for', async (w, watcher: Actor) => {
  expect(await w.s.read(watchedScreen, watcher)).toBeNull();
  const screen = await w.s.read(watchPageText, watcher);
  expect(screen).toContain('People search');
  const searched = String(w.memo.get(SEARCHED)).toLowerCase();
  expect(screen?.toLowerCase()).not.toContain(searched);
});
Then(
  '{actor} is told Bob is no longer online now within {int} seconds',
  async (w, watcher: Actor, seconds: number) => {
    await w.s.until((s) => watchEndedShown(s, watcher), {
      pred: Boolean,
      maxMs: seconds * SECOND_MS,
    });
  }
);
Then(
  '{actor} is told "Cedar" is no longer online now within {int} minutes',
  async (w, watcher: Actor, minutes: number) => {
    await w.s.until((s) => watchEndedShown(s, watcher), {
      pred: Boolean,
      maxMs: minutes * MINUTE_MS,
    });
  }
);
