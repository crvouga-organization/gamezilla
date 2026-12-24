import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { Handles } from '@product/test-ids-shared/handles';

export async function presenceShown(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  const ui = await actorUi(s, actor);
  return await ui.get(Handles.spaceMembersClose).isVisible();
}
