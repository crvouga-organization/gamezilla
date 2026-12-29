import {
  openBilling,
  subscribeToPlus,
} from '@product/billing-harness/billing-actions';
import { openProfileEdit } from '@product/profile-harness/profile-actions';
import {
  openProfileAddress,
  pressProfileControl,
} from '@product/profile-harness/profile-direct-open';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { otherDevice } from '@product/test-world-harness/platform';

async function appearance(s: ProductHarness, actor: string, card: string) {
  const ui = await actorUi(s, actor);
  return {
    theme: await ui.get(card).attribute('data-theme-banner'),
    badge: await ui.get('profile-membership-badge').isVisible(),
  };
}

Given(
  '{actor} starts a membership to customize their profile',
  async (w, actor: Actor) => {
    await w.s.apply(openBilling, actor);
    await w.s.apply(subscribeToPlus, actor);
  }
);

When(
  '{actor} previews the Aurora theme in Edit profile',
  async (w, actor: Actor) => {
    await w.s.apply(openProfileEdit, actor);
    await w.s.apply(pressProfileControl, actor, 'profile-preview-aurora');
  }
);

Then(
  '{actor} sees an Aurora preview and a sample badge',
  async (w, actor: Actor) => {
    await w.s.until((s) => appearance(s, actor, 'profile-theme-preview'), {
      pred: (shown) => shown.theme === 'aurora' && shown.badge,
    });
  }
);

Then(
  "{actor}'s profile still uses the default theme without a membership badge",
  async (w, actor: Actor) => {
    await w.s.apply(openProfileAddress, actor, '/profile');
    await w.s.until((s) => appearance(s, actor, 'profile-appearance'), {
      pred: (shown) => shown.theme === 'default' && !shown.badge,
    });
  }
);

When(
  '{actor} applies Aurora and turns on their membership badge',
  async (w, actor: Actor) => {
    await w.s.apply(pressProfileControl, actor, 'profile-apply-theme');
    await w.s.apply(pressProfileControl, actor, 'profile-show-badge');
  }
);

Then(
  "{actor}'s other device shows Aurora and their membership badge",
  async (w, actor: Actor) => {
    const device = otherDevice(actor);
    await w.s.apply(openProfileAddress, device, '/profile');
    await w.s.until((s) => appearance(s, device, 'profile-appearance'), {
      pred: (shown) => shown.theme === 'aurora' && shown.badge,
    });
  }
);
