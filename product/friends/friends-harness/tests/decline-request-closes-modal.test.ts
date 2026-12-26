import { expect, test } from 'bun:test';
import { declineFriendRequest } from '@product/friends-harness/friends-actions';
import { setupFriendRequest } from '@product/friends-harness/setup-friend-request';
import { searchUsername } from '@product/search-harness/search-actions';
import { searchResultVisible } from '@product/search-harness/search-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import {
  type actorUi,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import { actorUsername } from '@product/test-world-harness/run-scope';
import { openHarness } from './open-friends-harness';

type Driver = Awaited<ReturnType<typeof actorUi>>;
type DriverNode = ReturnType<Driver['get']>;

const SLOW_PHONE_DELAY_MS = 10;

function trackingHiddenWaits(ui: Driver, waitedHidden: string[]): Driver {
  const wrapNode = (testId: string, node: DriverNode): DriverNode => ({
    get: (inner) => node.get(inner),
    attribute: (name) => node.attribute(name),
    tap: (options) => node.tap(options),
    tapAt: (position, options) => node.tapAt(position, options),
    drag: (from, to, options) => node.drag(from, to, options),
    layout: () => node.layout(),
    input: (text, options) => node.input(text, options),
    selectFile: (file) => node.selectFile(file),
    clear: () => node.clear(),
    key: (key, phase) => node.key(key, phase),
    scroll: (direction, amount) => node.scroll(direction, amount),
    wait: (state, options) => node.wait(state, options),
    isVisible: () => node.isVisible(),
    text: () => node.text(),
    expect: {
      visible: (options) => node.expect.visible(options),
      text: (expected, options) => node.expect.text(expected, options),
      hidden: async (options) => {
        waitedHidden.push(testId);
        await node.expect.hidden(options);
      },
    },
  });
  return {
    kind: ui.kind,
    launch: () => ui.launch(),
    close: () => ui.close(),
    get: (testId) => wrapNode(testId, ui.get(testId)),
    key: (key) => ui.key(key),
    snapshotHtml: (options) => ui.snapshotHtml(options),
  };
}

const declineOnSlowPhoneThenSearch = scenarioAction({
  name: 'declineRequestClosesModal.declineOnSlowPhoneThenSearch',
  act: async (s, actorId: string, fromUsername: string) => {
    const actor = s.actors.get(actorId);
    if (actor === undefined) {
      throw new Error(`Expected ${actorId} to be launched`);
    }
    const waitedHidden: string[] = [];
    const originalUi = actor.ui;
    s.actors.set(actorId, {
      ...actor,
      ui: trackingHiddenWaits(originalUi, waitedHidden),
    });
    try {
      s.harness.setDeviceDataDelay(actorId, SLOW_PHONE_DELAY_MS);
      await Promise.resolve(declineFriendRequest.act(s, actorId, fromUsername));
      const sender = actorUsername(s, fromUsername);
      expect(waitedHidden).toEqual([
        Handles.notificationsFriendRequestDecline(sender),
        Handles.notificationsFriendRequestCard(sender),
      ]);
      expect(
        await originalUi
          .get(Handles.notificationsFriendRequestDecline(sender))
          .isVisible()
      ).toBe(false);
      await Promise.resolve(searchUsername.act(s, actorId, fromUsername));
    } finally {
      s.actors.set(actorId, actor);
    }
  },
});

test('declining a friend request waits for the decision modal to close before subsequent taps', async () => {
  await using s = await openHarness();
  await setupFriendRequest(s, 'alice', 'bob');
  await s.apply(declineOnSlowPhoneThenSearch, 'bob', 'alice');
  expect(await s.read(searchResultVisible, 'bob', 'alice')).toBe(true);
}, 60_000);
