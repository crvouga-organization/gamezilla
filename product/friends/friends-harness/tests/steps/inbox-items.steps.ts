import { expect } from 'bun:test';
import { friendRequestCardVisible } from '@product/friends-harness/friends-ui-reads';
import {
  archiveInboxItem,
  chooseInboxList,
  declineFromInbox,
  declineRetryOffered,
  inboxItemState,
  markInboxRead,
  openInboxItem,
} from '@product/friends-harness/inbox-items';
import { rememberedUsername } from '@product/profile-harness/remembered-username';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { cutConnection } from '@product/test-world-harness/platform';

const SECOND_MS = 1_000;

Given(
  '{actor} can see the friend request from {actor} in the inbox',
  async (w, actor: Actor, from: Actor) => {
    await w.s.until((s) =>
      friendRequestCardVisible(s, actor, rememberedUsername(w, from))
    );
  }
);

When(
  '{actor} opens the friend request from {actor}',
  async (w, actor: Actor, from: Actor) => {
    await w.s.apply(openInboxItem, actor, rememberedUsername(w, from));
  }
);

When('{actor} marks the inbox read', async (w, actor: Actor) => {
  await w.s.apply(markInboxRead, actor);
});

When(
  "{actor} tries to decline {actor}'s friend request in the inbox",
  async (w, actor: Actor, from: Actor) => {
    await w.s.apply(
      declineFromInbox,
      actor,
      rememberedUsername(w, from),
      'card'
    );
  }
);

Given(
  "{actor} has tried to decline {actor}'s friend request offline in the inbox",
  async (w, actor: Actor, from: Actor) => {
    const username = rememberedUsername(w, from);
    await w.s.until((s) => friendRequestCardVisible(s, actor, username));
    await cutConnection(w, actor);
    await w.s.apply(declineFromInbox, actor, username, 'card');
    await w.s.until((s) => declineRetryOffered(s, actor, username));
  }
);

Then(
  "{actor} can retry declining {actor}'s friend request without an offer to accept",
  async (w, actor: Actor, from: Actor) => {
    await w.s.until((s) =>
      declineRetryOffered(s, actor, rememberedUsername(w, from))
    );
  }
);

When(
  "{actor} retries declining {actor}'s friend request",
  async (w, actor: Actor, from: Actor) => {
    await w.s.apply(
      declineFromInbox,
      actor,
      rememberedUsername(w, from),
      'retry'
    );
  }
);

When(
  '{actor} archives the friend request from {actor}',
  async (w, actor: Actor, from: Actor) => {
    await w.s.apply(archiveInboxItem, actor, rememberedUsername(w, from));
  }
);

Given(
  '{actor} has archived the friend request from {actor}',
  async (w, actor: Actor, from: Actor) => {
    await w.s.apply(archiveInboxItem, actor, rememberedUsername(w, from));
  }
);

When('{actor} looks at the waiting inbox', async (w, actor: Actor) => {
  await w.s.apply(chooseInboxList, actor, 'waiting');
});

Then(
  "{actor}'s inbox shows the friend request from {actor} as marked opened",
  async (w, actor: Actor, from: Actor) => {
    const username = rememberedUsername(w, from);
    await w.s.until((harness) => inboxItemState(harness, actor, username), {
      pred: (state) => state === 'opened',
      maxMs: 15 * SECOND_MS,
    });
  }
);

Then(
  "{actor}'s inbox shows the friend request from {actor} as still waiting",
  async (w, actor: Actor, from: Actor) => {
    const username = rememberedUsername(w, from);
    await w.s.until((harness) => inboxItemState(harness, actor, username), {
      pred: (state) => state === 'waiting',
      maxMs: 15 * SECOND_MS,
    });
  }
);

Then(
  "{actor}'s archived inbox shows the friend request from {actor}",
  async (w, actor: Actor, from: Actor) => {
    await w.s.apply(chooseInboxList, actor, 'archived');
    const username = rememberedUsername(w, from);
    await w.s.until((harness) => inboxItemState(harness, actor, username), {
      pred: (state) => state !== null,
      maxMs: 15 * SECOND_MS,
    });
    expect(await w.s.read(inboxItemState, actor, username)).not.toBeNull();
  }
);
