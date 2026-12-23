import type { ProductHarness } from '@product/app-harness/harness';
import { nodeText, visible } from '@product/app-harness/observations';
import { Handles } from '@product/test-ids-shared/handles';

export async function removalShown(
  s: ProductHarness,
  actor: string,
  personName: string
): Promise<boolean> {
  const text = await nodeText(s, actor, [Handles.spaceRemoveSuccess]);
  return text?.includes(personName) === true;
}

export function removePersonOffered(
  s: ProductHarness,
  actor: string,
  memberId: string
): Promise<boolean> {
  return visible(s, actor, [Handles.spaceRemovePerson(memberId)]);
}
