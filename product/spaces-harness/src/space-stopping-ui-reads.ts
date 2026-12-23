import type { ProductHarness } from '@product/app-harness/harness';
import { visible } from '@product/app-harness/observations';
import { Handles } from '@product/test-ids-shared/handles';

export function stopOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return visible(s, actorId, [Handles.spaceStop]);
}
