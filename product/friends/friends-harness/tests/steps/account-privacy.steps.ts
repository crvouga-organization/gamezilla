import { expect } from 'bun:test';
import {
  confirmDeletion,
  proveAccount,
} from '@product/account-privacy-harness/privacy-actions';
import { requestDeletionReason } from '@product/friends-harness/privacy-actions';
import {
  nameEveryoneSeesOf,
  profileIdOf,
} from '@product/profile-harness/profile-ui-reads';
import {
  closeSpaceMembers,
  openSpaceLink,
  openSpaceMembers,
  startSpace,
} from '@product/spaces-harness/space-actions';
import {
  activeSpaceVisible,
  joinOffered,
  readSpaceLink,
  readSpacePresenceCount,
  spaceEndedShown,
  spaceMemberName,
  spaceMemberRowText,
} from '@product/spaces-harness/spaces-ui-reads';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import {
  recall,
  remember,
  signedInAccountKey,
} from '@product/test-world-harness/spec-world';

Then(
  '{actor} cannot open the deleted profile because the account was deleted',
  async (w, _actor: Actor) => {
    await w.s.apply(
      openDeletedProfile,
      _actor,
      String(recall(w, signedInAccountKey('alice')))
    );
    expect(await w.s.read(deletedProfileNotice, _actor)).toContain(
      'account was deleted'
    );
  }
);
Then(
  '{actor} is told the request is no longer available because the account was deleted',
  async (w, actor: Actor) => {
    await w.s.until((s) => requestDeletionReason(s, actor), {
      maxMs: 15_000,
      pred: (text) => text?.includes('account was deleted') === true,
    });
  }
);
Given(
  "{actor}'s account deletion has stopped {actor}'s space",
  async (w, actor: Actor, host: Actor) => {
    await w.s.apply(proveAccount, actor);
    await w.s.apply(startSpace, host);
    remember(w, 'spaceLink', await w.s.read(readSpaceLink, host));
    await w.s.apply(confirmDeletion, actor);
  }
);
When("{actor} opens Alice's space link", async (w, actor: Actor) => {
  await w.s.apply(openSpaceLink, actor, String(recall(w, 'spaceLink')));
});
Then(
  '{actor} cannot join because the space has stopped',
  async (w, actor: Actor) => {
    await w.s.until((s) => spaceEndedShown(s, actor), { maxMs: 15_000 });
    expect(await w.s.read(joinOffered, actor)).toBe(false);
  }
);
Then(
  '{actor} sees only {actor} in the space within {int} seconds',
  async (w, observer: Actor, remaining: Actor, seconds: number) => {
    const member = await w.s.read(profileIdOf, remaining);
    if (member === null)
      throw new Error(`${remaining} has no profile to identify`);
    const self = member === (await w.s.read(profileIdOf, observer));
    const expected = self
      ? 'You'
      : await w.s.read(nameEveryoneSeesOf, remaining);
    if (expected === null) throw new Error(`${remaining} has no public name`);
    await w.s.apply(openSpaceMembers, observer);
    await w.s.until(
      async (s) => ({
        count: await readSpacePresenceCount(s, observer),
        label: self
          ? await spaceMemberRowText(s, observer, member)
          : await spaceMemberName(s, observer, member),
      }),
      {
        maxMs: seconds * 1_000,
        pred: (row) =>
          row.count === 1 &&
          (self
            ? row.label?.includes(expected) === true
            : row.label === expected),
      }
    );
    await w.s.apply(closeSpaceMembers, observer);
  }
);
Then("{actor}'s space has not stopped", async (w, actor: Actor) => {
  expect(await w.s.read(activeSpaceVisible, actor)).toBe(true);
  expect(await w.s.read(spaceEndedShown, actor)).toBe(false);
});

import {
  deletedDeviceReply,
  deletedProfileNotice,
  openDeletedProfile,
  tryDeletedDeviceJoin,
} from '@product/friends-harness/deleted-device';

When(
  "{actor}'s other device attempts to join Bob's open space as the deleted account",
  async (w, actor: Actor) => {
    await w.s.apply(tryDeletedDeviceJoin, actor);
  }
);
Then(
  'Alice is told to sign in again because the account was deleted',
  async (w) => {
    const reply = await w.s.read(deletedDeviceReply);
    expect(reply?.status).toBe(401);
    expect<unknown>(reply?.body).toEqual({
      error: 'auth',
      reason: 'revoked',
      message: 'Sign in again because this account was deleted.',
    });
  }
);
