import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { shownText } from '@product/test-world-harness/observations';
import { actorUsername } from '@product/test-world-harness/run-scope';

export const keepShownRequest = scenarioAction({
  name: 'keepShownRequest',
  act: async (s, actor: string, from: string) => {
    const ui = await actorUi(s, actor);
    await ui.get(Handles.tabNotifications).tap();
    await ui
      .get(Handles.notificationsFriendRequestCard(actorUsername(s, from)))
      .tap();
    await ui
      .get(Handles.notificationsFriendRequestAccept(actorUsername(s, from)))
      .expect.visible();
    await s.session.advanceTime(1_000);
    await s.session.waitForIdle();
    await s.harness.drainServerFetch();
    s.harness.partition(`${actor}:events`, 'server-a');
  },
});

export const acceptShownRequest = scenarioAction({
  name: 'acceptShownRequest',
  act: async (s, actor: string, from: string) => {
    const ui = await actorUi(s, actor);
    await ui
      .get(Handles.notificationsFriendRequestAccept(actorUsername(s, from)))
      .tap();
    await s.session.waitForIdle();
  },
});

export async function requestDeletionReason(
  s: ProductHarness,
  actor: string
): Promise<string | null> {
  return shownText(s, actor, [Handles.friendRequestRefusal]);
}
