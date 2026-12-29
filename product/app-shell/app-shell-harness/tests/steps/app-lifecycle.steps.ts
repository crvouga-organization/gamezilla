import { expect } from 'bun:test';
import {
  followNotFoundWayBack,
  leaveAppOutdated,
  lookForPeople,
  notFoundShown,
  notFoundWayBackOffered,
  openAddress,
  updateApp,
  updateRequested,
} from '@product/app-shell-harness/app-lifecycle';
import {
  damageDeviceData,
  letTimePass,
  spawnActor,
} from '@product/test-world-harness/actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { cutConnection } from '@product/test-world-harness/platform';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const SECOND_MS = 1_000;
const UNASKED_MS = 15 * SECOND_MS;
const UNKNOWN_ADDRESS = '/no-such-place';

Given('{actor} has opened the app before', async (w, actor: Actor) => {
  await w.s.apply(spawnActor, actor);
});

Given("{actor}'s device data has become unusable", async (w, actor: Actor) => {
  await w.s.apply(damageDeviceData, actor);
});

When(
  '{actor} opens an address the app does not have',
  async (w, actor: Actor) => {
    await w.s.apply(openAddress, actor, UNKNOWN_ADDRESS);
  }
);

Given(
  '{actor} has opened an address the app does not have',
  async (w, actor: Actor) => {
    await w.s.apply(openAddress, actor, UNKNOWN_ADDRESS);
    await w.s.until((harness) => notFoundShown(harness, actor));
  }
);

Then(
  '{actor} is told there is nothing at that address',
  async (w, actor: Actor) => {
    await w.s.until((harness) => notFoundShown(harness, actor));
  }
);

Then('{actor} is offered the way back to Spaces', async (w, actor: Actor) => {
  await w.s.until((harness) => notFoundWayBackOffered(harness, actor));
});

When('{actor} takes the way back to Spaces', async (w, actor: Actor) => {
  await w.s.apply(followNotFoundWayBack, actor);
});

async function outdateWhileAway(w: HarnessWorld, actor: Actor): Promise<void> {
  await w.s.apply(spawnActor, actor);
  await cutConnection(w, actor);
  await w.s.apply(leaveAppOutdated, actor);
}

Given(
  "{actor}'s app became outdated while Alice was offline",
  async (w, actor: Actor) => {
    await outdateWhileAway(w, actor);
  }
);

Given(
  "{actor}'s app is older than the product accepts",
  async (w, actor: Actor) => {
    await outdateWhileAway(w, actor);
  }
);

When('{actor} looks for people', async (w, actor: Actor) => {
  await w.s.apply(lookForPeople, actor);
});

Then('{actor} is not asked to update the app', async (w, actor: Actor) => {
  await w.s.apply(letTimePass, UNASKED_MS);
  expect(await w.s.read(updateRequested, actor)).toBe(false);
});

When('{actor} updates the app', async (w, actor: Actor) => {
  await w.s.apply(updateApp, actor);
});

Then(
  '{actor} is asked to update the app within {int} seconds',
  async (w, actor: Actor, seconds: number) => {
    await w.s.until((harness) => updateRequested(harness, actor), {
      maxMs: seconds * SECOND_MS,
    });
  }
);
