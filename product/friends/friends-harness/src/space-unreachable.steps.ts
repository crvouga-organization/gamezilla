import { expect } from 'bun:test';
import {
  openSpacesTab,
  returnToLobby,
  returnToOwnSpace,
  startSpace,
  stopSpace,
} from '@product/spaces-harness/space-actions';
import { useThisDevice } from '@product/spaces-harness/space-device-control-ui';
import {
  forgetSpace,
  holdSpaceAnswers,
  tryReachingSpaceAgain,
} from '@product/spaces-harness/space-unreachable';
import {
  activeSpaceVisible,
  lobbySpaceCardVisible,
  readSpaceLink,
  spaceRetryOffered,
  spaceUnreachableShown,
} from '@product/spaces-harness/spaces-ui-reads';
import { restartApp } from '@product/test-world-harness/actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import {
  cutConnection,
  otherDevice,
} from '@product/test-world-harness/platform';
import { focusActor } from '@product/test-world-harness/shell-actions';

const SECOND_MS = 1_000;
const SETTLES_MS = 20 * SECOND_MS;
const GIVES_UP_MS = 60 * SECOND_MS;

Given(
  "{actor}'s lobby still lists a space {actor} hosted that no longer exists",
  async (w, actor: Actor, host: Actor) => {
    await w.s.apply(focusActor, host);
    await w.s.apply(startSpace, host);
    const link = await w.s.read(readSpaceLink, host);
    if (link === null) throw new Error(`${host} opened no space`);
    await w.s.apply(returnToLobby, host);
    await w.s.apply(forgetSpace, link);
    await w.s.apply(restartApp, host);
    await w.s.apply(openSpacesTab, actor);
    await w.s.until((surf) => lobbySpaceCardVisible(surf, actor, link), {
      maxMs: SETTLES_MS,
    });
  }
);

Given("{actor}'s space no longer exists", async (w, actor: Actor) => {
  const link = await w.s.read(readSpaceLink, actor);
  if (link === null) throw new Error(`${actor} is in no space`);
  await w.s.apply(forgetSpace, link);
});

Given(
  "{actor} has been told the space can't be reached right now",
  async (w, actor: Actor) => {
    await w.s.apply(returnToOwnSpace, actor);
    await w.s.until((surf) => spaceUnreachableShown(surf, actor), {
      maxMs: SETTLES_MS,
    });
  }
);

Given(
  '{actor} has returned to their space while offline',
  async (w, actor: Actor) => {
    await cutConnection(w, actor);
    await w.s.apply(returnToOwnSpace, actor);
  }
);

Given(
  "{actor}'s phone has not heard that she stopped the space on her other device",
  async (w, actor: Actor) => {
    await w.s.apply(useThisDevice, otherDevice(actor));
    await w.s.apply(holdSpaceAnswers, actor);
    await w.s.apply(stopSpace, otherDevice(actor));
    expect(await w.s.read(activeSpaceVisible, actor)).toBe(true);
  }
);

When("{actor}'s phone keeps waiting for the space", async (w, actor: Actor) => {
  await w.s.apply(focusActor, actor);
  await w.s.until(async (surf) => !(await activeSpaceVisible(surf, actor)), {
    maxMs: GIVES_UP_MS,
  });
});

When('{actor} tries again', async (w, actor: Actor) => {
  await w.s.apply(tryReachingSpaceAgain, actor);
});

Then(
  "{actor} is (still )told the space can't be reached right now within {int} seconds",
  async (w, actor: Actor, seconds: number) => {
    await w.s.until((surf) => spaceUnreachableShown(surf, actor), {
      maxMs: seconds * SECOND_MS,
    });
  }
);

Then(
  "{actor} is not told the space can't be reached",
  async (w, actor: Actor) => {
    expect(await w.s.read(spaceUnreachableShown, actor)).toBe(false);
  }
);

Then('{actor} is offered to try again', async (w, actor: Actor) => {
  expect(await w.s.read(spaceRetryOffered, actor)).toBe(true);
});
