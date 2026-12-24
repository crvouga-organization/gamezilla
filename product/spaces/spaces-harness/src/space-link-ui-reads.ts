import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { Handles } from '@product/test-ids-shared/handles';

export async function spaceLinkView(s: ProductHarness, actorId: string) {
  const ui = await actorUi(s, actorId);
  const joinOffered = await ui.get(Handles.spaceJoin).isVisible();
  if (await ui.get(Handles.spaceStopped).isVisible())
    return { linkDestination: 'stopped', joinOffered };
  if (await ui.get(Handles.spaceHostOffline).isVisible())
    return { linkDestination: 'host offline', joinOffered };
  if (await ui.get(Handles.spaceNotFound).isVisible())
    return { linkDestination: 'not found', joinOffered };
  if (joinOffered) return { linkDestination: 'open', joinOffered };
  if (await ui.get(Handles.spaceClose).isVisible())
    return { linkDestination: 'in space', joinOffered };
  return { linkDestination: 'none', joinOffered };
}
