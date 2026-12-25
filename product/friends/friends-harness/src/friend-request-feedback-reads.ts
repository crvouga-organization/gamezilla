import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';
import { showKnownPerson } from './known-person-view';

export async function requestWaitingToShare(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  await bringToFront(s, actor);
  const ui = await actorUi(s, actor);
  return ui.get(Handles.friendRequestPending).isVisible();
}

export async function requestUnavailableRefusal(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  await bringToFront(s, actor);
  const ui = await actorUi(s, actor);
  const text = await ui.get(Handles.friendRequestRefusal).text();
  return text?.includes('the person is unavailable') === true;
}

export async function blockRevealed(
  s: ProductHarness,
  actor: string,
  other: string
): Promise<boolean> {
  await showKnownPerson(s, actor, other);
  const ui = await actorUi(s, actor);
  const text = await ui.get(Handles.friendRequestRefusal).text();
  return /block/i.test(text ?? '');
}
