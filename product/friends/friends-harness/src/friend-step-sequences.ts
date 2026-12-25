import { rememberedUsername } from '@product/profile-harness/remembered-username';
import { closeSpaceScreen } from '@product/spaces-harness/space-actions';
import { activeSpaceVisible } from '@product/spaces-harness/spaces-ui-reads';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';
import type { Actor } from '@product/test-world-harness/parameter-types';
import {
  backToTabs,
  focusActor,
} from '@product/test-world-harness/shell-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { openFriendsList } from './friends-actions';
import { friendLiveBadgeVisible } from './friends-ui-reads';
import { blockPerson, openPersonFromSearch } from './person-actions';

export function sameActor(expected: Actor, given: Actor, step: string): void {
  if (expected !== given) {
    throw new Error(`${step}: expected ${expected}'s profile, got ${given}'s`);
  }
}

export async function accountId(
  w: HarnessWorld,
  actor: Actor
): Promise<string> {
  const id = await w.s.read(accountIdOf, actor);
  if (id === null) throw new Error(`${actor} has no account`);
  return id;
}

export async function block(
  w: HarnessWorld,
  actor: Actor,
  other: Actor
): Promise<void> {
  await w.s.apply(focusActor, actor);
  if (await w.s.read(activeSpaceVisible, actor))
    await w.s.apply(closeSpaceScreen, actor);
  await w.s.apply(backToTabs, actor);
  const username = rememberedUsername(w, other);
  await w.s.apply(openPersonFromSearch, actor, username);
  await w.s.apply(blockPerson, actor, username);
}

export async function untilShownLive(
  w: HarnessWorld,
  actor: Actor,
  host: Actor,
  maxMs?: number
): Promise<void> {
  const hostId = await accountId(w, host);
  await w.s.apply(focusActor, actor);
  await w.s.apply(openFriendsList, actor);
  await w.s.until(
    (surf: ProductHarness) => friendLiveBadgeVisible(surf, actor, hostId),
    maxMs === undefined ? undefined : { maxMs }
  );
}
