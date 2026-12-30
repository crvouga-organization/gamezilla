import { expect } from 'bun:test';
import { leaveAvatarEditor } from '@product/profile-harness/avatar-actions';
import { openProfileAvatarShortcut } from '@product/profile-harness/profile-actions';
import { profileAddress } from '@product/profile-harness/profile-direct-open';
import { Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

When(
  '{actor} opens the avatar shortcut on their profile',
  async (w, actor: Actor) => {
    await w.s.apply(openProfileAvatarShortcut, actor);
  }
);
When(
  '{actor} closes the avatar editor without a change',
  async (w, actor: Actor) => {
    await w.s.apply(leaveAvatarEditor, actor, 'profile');
  }
);
Then(
  '{actor} returns to Profile after closing the avatar editor',
  async (w, actor: Actor) => {
    expect(await w.s.read(profileAddress, actor)).toBe('/profile');
  }
);
