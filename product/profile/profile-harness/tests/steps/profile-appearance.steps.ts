import {
  openBilling,
  subscribeToOffer,
} from '@product/billing-harness/billing-actions';
import {
  cancelAvatarEdits,
  chooseDinosaur,
  leaveAvatarEditor,
  openAvatarEditor,
  openProfileEdit,
  saveAvatar,
} from '@product/profile-harness/profile-actions';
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
    species: (await ui.get(card).isVisible())
      ? await ui
          .get(card)
          .attribute(card === 'pet-preview' ? 'data-species' : 'data-kind')
      : null,
    badge: await ui.get('profile-badge').isVisible(),
  };
}

Given(
  '{actor} starts a subscription to customize their profile',
  async (w, actor: Actor) => {
    await w.s.apply(openBilling, actor);
    await w.s.apply(subscribeToOffer, actor);
  }
);

When(
  '{actor} previews a triceratops in Dinosaur studio',
  async (w, actor: Actor) => {
    await w.s.apply(openProfileEdit, actor);
    await w.s.apply(openAvatarEditor, actor);
    await w.s.apply(chooseDinosaur, actor, 'triceratops');
  }
);

Then('{actor} sees a triceratops preview', async (w, actor: Actor) => {
  await w.s.until((s) => appearance(s, actor, 'pet-preview'), {
    pred: (shown) => shown.species === 'triceratops',
  });
});

Then(
  "{actor}'s profile still has the default dinosaur and no badge",
  async (w, actor: Actor) => {
    await w.s.apply(cancelAvatarEdits, actor, true);
    await w.s.apply(openProfileAddress, actor, '/profile');
    await w.s.until((s) => appearance(s, actor, 'profile-appearance'), {
      pred: (shown) => shown.species === 'rex' && !shown.badge,
    });
  }
);

When(
  '{actor} shares the triceratops and turns on their profile badge',
  async (w, actor: Actor) => {
    await w.s.apply(pressProfileControl, actor, 'profile-share-pet');
    await w.s.apply(saveAvatar, actor);
    await w.s.apply(leaveAvatarEditor, actor);
    await w.s.apply(pressProfileControl, actor, 'profile-show-badge');
  }
);

Then(
  "{actor}'s other device shows the triceratops and their profile badge",
  async (w, actor: Actor) => {
    const device = otherDevice(actor);
    await w.s.apply(openProfileAddress, device, '/profile');
    await w.s.until((s) => appearance(s, device, 'profile-appearance'), {
      pred: (shown) => shown.species === 'triceratops' && shown.badge,
    });
  }
);
