import { expect } from 'bun:test';
import {
  openBilling,
  subscribeToOffer,
} from '@product/billing-harness/billing-actions';
import {
  openSpacesTab,
  startSpace,
} from '@product/spaces-harness/space-actions';
import {
  closeSpaceShare,
  openSpaceShare,
} from '@product/spaces-harness/space-removal-actions';
import {
  joinRetryOffered,
  lobbySpaceCardVisible,
  otherDeviceInSameSpace,
  readSpaceLink,
  returnToSpaceOffered,
  spaceHostOfflineShown,
} from '@product/spaces-harness/spaces-ui-reads';
import { shownSpaceLink } from '@product/spaces-harness/take-space-link';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  returnToTabs,
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import {
  cutConnection,
  otherDevice,
} from '@product/test-world-harness/platform';
import { focusActor } from '@product/test-world-harness/shell-actions';
import {
  type HarnessWorld,
  remember,
} from '@product/test-world-harness/spec-world';
import { recalledText } from './recalled-values';

const OFFLINE_SPACE_LINK = 'offlineSpaceLink';

Then('{actor} can try joining again', async (w, actor: Actor) => {
  expect(await w.s.read(joinRetryOffered, actor)).toBe(true);
});

Given('{actor} is offline on a fresh device', async (w, actor: Actor) => {
  expect(await w.s.read((s) => s.actors.has(actor))).toBe(false);
  await cutConnection(w, actor);
});

Given('{actor} is hosting a space created offline', async (w, actor: Actor) => {
  await cutConnection(w, actor);
  await w.s.apply(startSpace, actor);
  const link = await w.s.read(readSpaceLink, actor);
  expect(link).not.toBeNull();
  remember(w, OFFLINE_SPACE_LINK, link);
});

Then('{actor} is in the same space', async (w, actor: Actor) => {
  expect(await w.s.read(shownSpaceLink, actor)).toBe(
    recalledText(w, OFFLINE_SPACE_LINK)
  );
});

When(
  "{actor}'s other device returns to their space",
  async (w, actor: Actor) => {
    await w.s.apply(openSpacesTab, otherDevice(actor));
  }
);

Then(
  '{actor} is not offered to return to their space on her other device',
  async (w, actor: Actor) => {
    const device = otherDevice(actor);
    const link = recalledText(w, OFFLINE_SPACE_LINK);
    expect(await w.s.read(lobbySpaceCardVisible, device, link)).toBe(false);
    expect(await w.s.read(returnToSpaceOffered, device)).toBe(false);
  }
);

Then("{actor}'s other device is in the same space", async (w, actor: Actor) => {
  await w.s.until((s) => otherDeviceInSameSpace(s, actor), {
    maxMs: 20_000,
  });
});

Then(
  "{actor}'s other device is in the space her phone created",
  async (w, actor: Actor) => {
    const created = recalledText(w, OFFLINE_SPACE_LINK);
    await w.s.until((s) => shownSpaceLink(s, otherDevice(actor)), {
      pred: (link) => link === created,
      maxMs: 20_000,
    });
  }
);

async function hostOfflineOnBothDevices(
  w: HarnessWorld,
  actor: Actor,
  plus: boolean
): Promise<void> {
  await w.s.apply(signInWithGoogle, actor);
  if (plus) {
    await w.s.apply(openBilling, actor);
    await w.s.apply(subscribeToOffer, actor);
  }
  await w.s.apply(signInWithGoogleAsAccount, otherDevice(actor), actor);
  await w.s.apply(returnToTabs, otherDevice(actor));
  await cutConnection(w, actor);
  await cutConnection(w, otherDevice(actor));
  await w.s.apply(startSpace, actor);
  const link = await w.s.read(readSpaceLink, actor);
  expect(link).not.toBeNull();
  remember(w, OFFLINE_SPACE_LINK, link);
  await w.s.advanceTime(1_000);
  await w.s.apply(startSpace, otherDevice(actor));
}

Given(
  '{actor} is hosting a space created offline on her phone and a later space created offline on her other device',
  async (w, actor: Actor) => {
    await hostOfflineOnBothDevices(w, actor, false);
  }
);

Given(
  '{actor} is a subscriber hosting a space created offline on her phone and a later space created offline on her other device',
  async (w, actor: Actor) => {
    await hostOfflineOnBothDevices(w, actor, true);
  }
);

Given(
  '{actor} asks to prepare both space links while offline',
  async (w, actor: Actor) => {
    for (const device of [actor, otherDevice(actor)]) {
      await w.s.apply(focusActor, device);
      await w.s.apply(openSpaceShare, device);
      const ui = await w.s.read(actorUi, device);
      const prepare = ui.get(Handles.spaceCopyLink);
      await prepare.expect.text('Prepare link');
      await prepare.tap();
      await w.s.apply(closeSpaceShare, device);
    }
  }
);

Then(
  '{actor} is told the host is offline within {int} seconds',
  async (w, actor: Actor, seconds: number) => {
    await w.s.apply(focusActor, actor);
    await w.s.until((surface) => spaceHostOfflineShown(surface, actor), {
      maxMs: seconds * 1_000,
    });
  }
);

Then('{actor} is not told the host is offline', async (w, actor: Actor) => {
  await w.s.apply(focusActor, actor);
  await w.s.advanceTime(20_000);
  expect(await w.s.read(spaceHostOfflineShown, actor)).toBe(false);
});
