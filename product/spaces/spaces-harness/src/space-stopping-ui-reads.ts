import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { spaceEndOffered } from './space-bar-gestures';
import { SPACE_WAIT_MS } from './space-ui';

export async function stopOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return spaceEndOffered(await actorUi(s, actorId), 'stop', SPACE_WAIT_MS);
}
