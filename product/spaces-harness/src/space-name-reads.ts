import type { ProductHarness } from '@product/app-harness/harness';

import { spaceNameShown } from './spaces-ui-reads';

export async function spaceNamedAfterShown(
  s: ProductHarness,
  actorId: string,
  hostName: string
): Promise<boolean> {
  return (await spaceNameShown(s, actorId)) === `${hostName}’s space`;
}
