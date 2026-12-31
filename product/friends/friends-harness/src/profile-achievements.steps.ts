import { expect } from 'bun:test';
import { pressProfileControl } from '@product/profile-harness/profile-direct-open';
import { Then } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { togetherBadgeText } from './friends-ui-reads';
import { expectPersonScreen } from './known-person-view';

async function achievement(w: HarnessWorld, viewer: Actor, earned: boolean) {
  await w.s.apply(pressProfileControl, viewer, 'profile-tabs-badges');
  const row = await w.s.until((s) => togetherBadgeText(s, viewer), {
    pred: (text) => text !== null,
  });
  expect(row).toContain('Better together');
  expect(row).toContain(earned ? 'Earned' : 'Goal');
}

Then(
  '{actor} sees Better together among their earned achievements',
  async (w, actor: Actor) => achievement(w, actor, true)
);
Then(
  "{actor} sees Better together among {actor}'s earned achievements",
  async (w, actor: Actor, owner: Actor) => {
    await w.s.read(expectPersonScreen, actor, owner);
    await achievement(w, actor, true);
  }
);
Then('{actor} sees Better together as a goal', async (w, actor: Actor) =>
  achievement(w, actor, false)
);
