import { expect } from 'bun:test';
import { Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { otherDevice } from '@product/test-world-harness/platform';
import { openSpaceLink } from '@product/spaces-harness/space-actions';
import { leaveOffered } from '@product/spaces-harness/spaces-ui-reads';
import { rememberedSpaceLink } from './spaces.steps';

When(
  "{actor}'s other device opens Alice's space link",
  async (w, actor: Actor) => {
    await w.s.apply(openSpaceLink, otherDevice(actor), rememberedSpaceLink(w));
  }
);

Then("{actor}'s other device can leave the space", async (w, actor: Actor) => {
  await w.s.until((s) => leaveOffered(s, otherDevice(actor)), {
    maxMs: 20_000,
    pred: Boolean,
  });
});

Then('{actor} can leave the space', async (w, actor: Actor) => {
  expect(await w.s.read(leaveOffered, actor)).toBe(true);
});

Then('{actor} is not offered to leave the space', async (w, actor: Actor) => {
  expect(await w.s.read(leaveOffered, actor)).toBe(false);
});
