import { expect, test } from 'bun:test';
import { openFriendsList } from '@product/friends-harness/friends-actions';
import { pendingRequestStored } from '@product/friends-harness/relationship-reads';
import { setupFriendRequest } from '@product/friends-harness/setup-friend-request';
import { searchUsername } from '@product/search-harness/search-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';
import { actorUsername } from '@product/test-world-harness/run-scope';
import { openHarness } from './open-friends-harness';

const resizeRecipient = scenarioAction({
  name: 'resizeRecipient',
  act: async (s, width: number, height: number) => {
    const device = s.actors.get('bob');
    if (!device) throw new Error('Missing Bob’s device');
    await device.setViewport({ width, height });
    await s.session.waitForIdle();
  },
});

// regression: search-phone-hides-friend-requests
test.each([
  [390, 844],
  [1440, 900],
])(
  'Search shows the matching requester and Friends handles all requests at %i×%i',
  async (width, height) => {
    await using s = await openHarness();
    await setupFriendRequest(s, 'alice', 'bob');
    await setupFriendRequest(s, 'carol', 'bob');
    await s.apply(resizeRecipient, width, height);
    const bob = await s.read(actorUi, 'bob');
    const alice = await s.read(actorUsername, 'alice');
    const carol = await s.read(actorUsername, 'carol');
    const count = bob.get('friend-requests-count');
    const entry = bob.get('friend-requests-entry');
    const accept = bob.get(Handles.friendConfirm(alice));
    const decline = bob.get(Handles.friendDecline(carol));

    await s.apply(searchUsername, 'bob', 'alice');
    await bob.get(Handles.searchUserResultOpen(alice)).expect.visible();
    await accept.expect.visible({ timeoutMs: 15_000 });
    await bob.get(Handles.friendDecline(alice)).expect.visible();
    expect(await decline.isVisible()).toBe(false);
    expect(await count.isVisible()).toBe(false);
    expect(await entry.isVisible()).toBe(false);

    await bob.get(Handles.searchInput).clear();
    await accept.expect.hidden();
    expect(await count.isVisible()).toBe(false);
    expect(await entry.isVisible()).toBe(false);
    expect(await bob.get('recommended-friends-section').isVisible()).toBe(
      false
    );

    await s.apply(openFriendsList, 'bob');
    await count.expect.text('2');
    if (width === 390) await entry.tap();
    else expect(await entry.isVisible()).toBe(false);
    await accept.expect.visible();
    await decline.expect.visible();
    await accept.tap();
    await accept.expect.hidden();
    await decline.tap();
    await decline.expect.hidden();
    await count.expect.hidden();
    await bob.get(Handles.friendsListRow(alice)).expect.visible();
    expect(await bob.get(Handles.friendsListRow(carol)).isVisible()).toBe(
      false
    );
    for (const sender of ['alice', 'carol']) {
      await s.until((world) => pendingRequestStored(world, sender, 'bob'), {
        pred: (pending) => !pending,
      });
    }
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);
