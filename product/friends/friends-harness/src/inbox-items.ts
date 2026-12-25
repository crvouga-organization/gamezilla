import { openInbox } from '@product/notifications-harness/notifications-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { actorUsername } from '@product/test-world-harness/run-scope';
import { focusActor } from '@product/test-world-harness/shell-actions';

const WAIT_MS = 15_000;

const LIST_HANDLE = {
  ordinary: Handles.notificationsFilterAll,
  waiting: Handles.notificationsFilterWaiting,
  archived: Handles.notificationsFilterArchived,
} as const;

export type InboxList = keyof typeof LIST_HANDLE;

export async function onInbox(
  s: ProductHarness,
  actorId: string
): Promise<void> {
  await Promise.resolve(focusActor.act(s, actorId));
  const ui = await actorUi(s, actorId);
  if (await ui.get(Handles.notificationsFilterAll).isVisible()) return;
  await Promise.resolve(openInbox.act(s, actorId));
  await ui.get(Handles.notificationsFilterAll).expect.visible({
    timeoutMs: WAIT_MS,
  });
}

export const openInboxItem = scenarioAction({
  name: 'openInboxItem',
  act: async (s, actorId: string, fromUsername: string) => {
    await onInbox(s, actorId);
    const ui = await actorUi(s, actorId);
    await ui
      .get(
        Handles.notificationsFriendRequestCard(actorUsername(s, fromUsername))
      )
      .tap({ timeoutMs: WAIT_MS });
    await s.session.waitForIdle();
  },
});

export const markInboxRead = scenarioAction({
  name: 'markInboxRead',
  act: async (s, actorId: string) => {
    await onInbox(s, actorId);
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.notificationsMarkAllRead).tap({ timeoutMs: WAIT_MS });
    await s.session.waitForIdle();
  },
});

export const archiveInboxItem = scenarioAction({
  name: 'archiveInboxItem',
  act: async (s, actorId: string, fromUsername: string) => {
    await onInbox(s, actorId);
    const ui = await actorUi(s, actorId);
    const card = Handles.notificationsFriendRequestCard(
      actorUsername(s, fromUsername)
    );
    await ui
      .get(Handles.notificationsCardMenu(card))
      .tap({ timeoutMs: WAIT_MS });
    await ui
      .get(Handles.notificationsArchive(card))
      .tap({ timeoutMs: WAIT_MS });
    await s.session.waitForIdle();
  },
});

export const chooseInboxList = scenarioAction({
  name: 'chooseInboxList',
  act: async (s, actorId: string, list: InboxList) => {
    await onInbox(s, actorId);
    const ui = await actorUi(s, actorId);
    await ui.get(LIST_HANDLE[list]).tap({ timeoutMs: WAIT_MS });
    await s.session.waitForIdle();
  },
});

export async function inboxItemState(
  s: ProductHarness,
  actorId: string,
  fromUsername: string
): Promise<string | null> {
  const ui = await actorUi(s, actorId);
  const card = ui.get(
    Handles.notificationsFriendRequestCard(actorUsername(s, fromUsername))
  );
  if (!(await card.isVisible())) return null;
  return card.attribute('data-inbox-state');
}
