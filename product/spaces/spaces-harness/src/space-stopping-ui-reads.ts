import type { ProductHarness } from '@product/test-world-harness/harness';
import { visible } from '@product/test-world-harness/observations';
import { Handles } from '@product/test-ids-shared/handles';

export function stopOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return visible(s, actorId, [Handles.spaceStop]);
}
