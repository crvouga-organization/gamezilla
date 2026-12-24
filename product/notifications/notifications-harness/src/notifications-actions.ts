import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import {
  expectShellShown,
  minimizeSpace,
  spaceBarShown,
} from '@product/test-world-harness/driver-gestures';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import { Handles } from '@product/test-ids-shared/handles';

const WAIT_MS = 10_000;

export const openInbox = scenarioAction({
  name: 'openInbox',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await expectShellShown(ui, WAIT_MS);
    if (!(await ui.get(Handles.tabNotifications).isVisible())) {
      if (await spaceBarShown(ui)) {
        await minimizeSpace(ui, WAIT_MS);
        await s.session.waitForIdle();
      }
      if (!(await ui.get(Handles.tabNotifications).isVisible()))
        await Promise.resolve(backToTabs.act(s, actorId));
    }
    await ui.get(Handles.tabNotifications).tap({ timeoutMs: WAIT_MS });
    await s.session.waitForIdle();
  },
});

export async function inboxAsksToSignIn(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  return ui.get('permission-denial').isVisible();
}

export const NOTIFICATIONS_HARNESS_ACTIONS = [openInbox];
