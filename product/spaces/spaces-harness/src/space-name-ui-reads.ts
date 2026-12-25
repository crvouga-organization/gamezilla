import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { SPACE_WAIT_MS, tapSpaceAction } from './space-ui';

export async function readSavedSpaceName(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  await tapSpaceAction(s, actorId, Handles.spaceRename);
  const ui = await actorUi(s, actorId);
  const input = ui.get(Handles.spaceRenameInput);
  await input.expect.visible({ timeoutMs: SPACE_WAIT_MS });
  const name = await input.text();
  const cancel = ui.get(Handles.spaceRenameCancel);
  await cancel.tap({ timeoutMs: SPACE_WAIT_MS });
  await cancel.expect.hidden({ timeoutMs: SPACE_WAIT_MS });
  await ui.get(Handles.spaceMembersClose).tap({ timeoutMs: SPACE_WAIT_MS });
  return name;
}
