import { expect } from 'bun:test';
import { removeFriend } from '@product/friends-harness/friends-actions';
import { friendRowVisible } from '@product/friends-harness/friends-ui-reads';
import { renameSpace } from '@product/spaces-harness/space-actions';
import { cancelRenameSpace } from '@product/spaces-harness/space-name-rule-actions';
import { stopOffered } from '@product/spaces-harness/space-stopping-ui-reads';
import { spaceNameRefusalShown } from '@product/spaces-harness/spaces-ui-reads';
import { returnToTabs } from '@product/test-world-harness/auth-actions';
import { Given, Then } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { backToTabs } from '@product/test-world-harness/shell-actions';

Given(
  '{actor} has tried to rename the space to {string} and been told it is not allowed',
  async (w, actor: Actor, name: string) => {
    await w.s.apply(renameSpace, actor, name);
    expect(await w.s.read(spaceNameRefusalShown, actor)).toBe(true);
    await w.s.apply(cancelRenameSpace, actor);
  }
);

Then('{actor} can stop the space', async (w, actor: Actor) => {
  expect(await w.s.read(stopOffered, actor)).toBe(true);
});

Then('{actor} is not offered to stop the space', async (w, actor: Actor) => {
  expect(await w.s.read(stopOffered, actor)).toBe(false);
});

Given(
  '{actor} and {actor} are no longer friends',
  async (w, actor: Actor, other: Actor) => {
    await w.s.apply(backToTabs, actor);
    await w.s.apply(removeFriend, actor, other);
    expect(await w.s.read(friendRowVisible, actor, other)).toBe(false);
    await w.s.apply(returnToTabs, actor);
  }
);
