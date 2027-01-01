import { ElementNotFoundError } from '@platform/ui-testing-shared/element-not-found-error';
import { Handles } from '@product/test-ids-shared/handles';
import type { ProductHarness } from './harness';
import { visible } from './observations';
import { nodeAt } from './ui-nodes';

async function attributeOf(
  s: ProductHarness,
  actorId: string,
  testId: string,
  name: string
): Promise<string | null> {
  const node = nodeAt(s, actorId, [testId]);
  if (node === null || !(await node.isVisible())) return null;
  try {
    return await node.attribute(name);
  } catch (err) {
    if (err instanceof ElementNotFoundError) return null;
    throw err;
  }
}

export async function refusedChangeShown(
  s: ProductHarness,
  actorId: string
): Promise<{ readonly change: string; readonly reason: string } | null> {
  const change = await attributeOf(
    s,
    actorId,
    Handles.refusedChange,
    'data-mutation'
  );
  const reason = await attributeOf(
    s,
    actorId,
    Handles.refusedChange,
    'data-code'
  );
  if (change === null || reason === null) return null;
  return { change, reason };
}

export async function signedOutNoticeShown(
  s: ProductHarness,
  actorId: string
): Promise<{ readonly unsharedNotKept: boolean } | null> {
  const unshared = await attributeOf(
    s,
    actorId,
    Handles.signedOutNotice,
    'data-unshared'
  );
  if (unshared === null) return null;
  return { unsharedNotKept: unshared === 'removed-locally' };
}

export function signInAgainOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return visible(s, actorId, [Handles.signedOutNoticeSignIn]);
}
