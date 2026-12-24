import { expect } from 'bun:test';
import { removeFriend } from '@product/friends-harness/friends-actions';
import { friendRowVisible } from '@product/friends-harness/friends-ui-reads';
import { returnToTabs } from '@product/test-world-harness/auth-actions';
import { Given } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { backToTabs } from '@product/test-world-harness/shell-actions';

Given(
  '{actor} and {actor} are no longer friends',
  async (w, actor: Actor, other: Actor) => {
    await w.s.apply(backToTabs, actor);
    await w.s.apply(removeFriend, actor, other);
    expect(await w.s.read(friendRowVisible, actor, other)).toBe(false);
    await w.s.apply(returnToTabs, actor);
  }
);
