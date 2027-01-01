import { expect } from 'bun:test';
import { onlineNowRow } from '@product/observatory-actions-harness/session-reads';
import {
  closePersonApp,
  openPersonApp,
  othersOnlineNow,
} from '@product/observatory-actions-harness/user-observatory-actions';
import {
  lookForOpponent,
  stayAloneAsGuest,
} from '@product/observatory-harness/person-activity-actions';
import { searchNeedsAccount } from '@product/search-harness/search-ui-reads';
import { openSpaceLink } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { letTimePass } from '@product/test-world-harness/actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { openSettings } from '@product/test-world-harness/shell-actions';

const SECOND_MS = 1_000;
const SHOWN_MS = 10_000;

Given(
  '{actor} is looking for a multiplayer opponent for {string}',
  async (w, actor: Actor, game: string) => {
    await w.s.apply(lookForOpponent, actor, game);
  }
);

Given(
  '{actor} has played alone as a guest for {int} minutes',
  async (w, actor: Actor, minutes: number) => {
    await w.s.apply(stayAloneAsGuest, actor, minutes);
  }
);

When(
  '{actor} plays alone as a guest for {int} minutes',
  async (w, actor: Actor, minutes: number) => {
    await w.s.apply(stayAloneAsGuest, actor, minutes);
  }
);
When('{actor} opens the app', async (w, actor: Actor) => {
  await w.s.apply(openPersonApp, actor);
});
When('{actor} closes the app', async (w, actor: Actor) => {
  await w.s.apply(closePersonApp, actor);
});
When('{actor} opens Settings', async (w, actor: Actor) => {
  await w.s.apply(openSettings, actor);
});
When(
  "{actor} opens {actor}'s space link",
  async (w, visitor: Actor, host: Actor) => {
    const link = await w.s.read(readSpaceLink, host);
    if (link === null) throw new Error(`${host} has no space link to open`);
    await w.s.apply(openSpaceLink, visitor, link);
  }
);

Then('{actor} is told search needs an account', async (w, actor: Actor) => {
  expect(await w.s.read(searchNeedsAccount, actor)).toBe(true);
});
Then(
  '{actor} still sees nobody else online after {int} seconds',
  async (w, observer: Actor, seconds: number) => {
    await w.s.apply(letTimePass, seconds * SECOND_MS);
    expect(await w.s.read(othersOnlineNow, observer)).toEqual([]);
  }
);
Then(
  '{actor} sees {actor} online now as a person looking for a multiplayer opponent for {string}',
  async (w, observer: Actor, person: Actor, game: string) => {
    await w.s.until((s) => onlineNowRow(s, observer, person), {
      pred: (text) =>
        text?.toLowerCase().includes(`opponent for ${game.toLowerCase()}`) ===
        true,
      maxMs: SHOWN_MS,
    });
  }
);
Then(
  '{actor} sees {actor} online now',
  async (w, observer: Actor, person: Actor) => {
    await w.s.until((s) => onlineNowRow(s, observer, person), {
      pred: (text) => text !== null,
      maxMs: SHOWN_MS,
    });
  }
);
Then('{actor} sees nobody else online now', async (w, observer: Actor) => {
  expect(await w.s.read(othersOnlineNow, observer)).toEqual([]);
});
Then(
  '{actor} does not see {actor} online now',
  async (w, observer: Actor, person: Actor) => {
    expect(await w.s.read(onlineNowRow, observer, person)).toBeNull();
  }
);
Then(
  '{actor} sees {actor} online now within {int} seconds',
  async (w, observer: Actor, person: Actor, seconds: number) => {
    await w.s.until((s) => onlineNowRow(s, observer, person), {
      pred: (text) => text !== null,
      maxMs: seconds * SECOND_MS,
    });
  }
);
Then(
  '{actor} does not see {actor} online now within {int} seconds',
  async (w, observer: Actor, person: Actor, seconds: number) => {
    await w.s.until((s) => onlineNowRow(s, observer, person), {
      pred: (text) => text === null,
      maxMs: seconds * SECOND_MS,
    });
  }
);
