import { expect } from 'bun:test';
import { grantOperatorPermissions } from '@product/observatory-actions-harness/operator-access-actions';
import {
  emailOf,
  watchEndedShown,
  watchedPlace,
  watchedScreen,
  watchPageText,
} from '@product/observatory-actions-harness/session-reads';
import {
  openPersonApp,
  watchLive,
} from '@product/observatory-actions-harness/user-observatory-actions';
import { requestLiveUpdate } from '@product/observatory-harness/person-activity-actions';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { searchUsername } from '@product/search-harness/search-actions';
import { letTimePass } from '@product/test-world-harness/actions';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import {
  backToTabs,
  openAccount,
} from '@product/test-world-harness/shell-actions';

const SECOND_MS = 1_000;
const SEARCHED = 'observatory:searched-for';
const LAST_PLACE = 'observatory:last-place';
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
  '{actor} requests an update after {int} {word}',
  async (w, watcher: Actor, count: number, unit: string) => {
    expect(['seconds', 'minutes']).toContain(unit);
    const duration = unit === 'minutes' ? 60 * SECOND_MS : SECOND_MS;
    await w.s.apply(letTimePass, count * duration);
    const place = await w.s.read(watchedPlace, watcher);
    expect(place).toBeTruthy();
    w.memo.set(LAST_PLACE, place);
    await w.s.apply(requestLiveUpdate, watcher);
  }
);

Then(
  '{actor} still sees the last place with no newer report after {int} seconds',
  async (w, watcher: Actor, seconds: number) => {
    await w.s.apply(letTimePass, seconds * SECOND_MS);
    expect(await w.s.read(watchPageText, watcher)).toContain(
      'Request sent. No newer report yet.'
    );
    const previous = String(w.memo.get(LAST_PLACE));
    expect(await w.s.read(watchedPlace, watcher)).toBe(previous);
  }
);

Then(
  '{actor} sees a new report within {int} seconds',
  async (w, watcher: Actor, seconds: number) => {
    await w.s.until((s) => watchPageText(s, watcher), {
      pred: (text) => text?.includes('New report received.') === true,
      maxMs: seconds * SECOND_MS,
    });
  }
);

Then(
  "{actor} sees Bob's place in the app within {int} seconds",
  async (w, watcher: Actor, seconds: number) => {
    await w.s.until((s) => watchedPlace(s, watcher), {
      pred: (place) => place !== null && place.length > 0,
      maxMs: seconds * SECOND_MS,
    });
    const { env } = await w.s.read(({ harness }) =>
      harness.spawnClient(watcher)
    );
    expect(env.serverDemand?.needsLiveSocket()).toBe(true);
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
    const { env } = await w.s.read(({ harness }) =>
      harness.spawnClient(watcher)
    );
    await w.s.until(
      async (s) => ({
        ended: await watchEndedShown(s, watcher),
        connected: env.serverDemand?.needsLiveSocket(),
      }),
      {
        pred: ({ ended, connected }) => ended && connected === false,
        maxMs: seconds * SECOND_MS,
      }
    );
  }
);
