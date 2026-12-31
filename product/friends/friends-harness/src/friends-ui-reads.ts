import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { actorUsername } from '@product/test-world-harness/run-scope';
import { onInbox } from './inbox-items';
import { showKnownPerson } from './known-person-view';

async function focus(ui: Awaited<ReturnType<typeof actorUi>>): Promise<void> {
  await ui.get('harness-focus-probe').expect.hidden({ timeoutMs: 1 });
}

export async function friendRowVisible(
  s: ProductHarness,
  actorId: string,
  username: string
): Promise<boolean> {
  try {
    const ui = await actorUi(s, actorId);
    await focus(ui);
    return await ui
      .get(Handles.friendsListRow(actorUsername(s, username)))
      .isVisible();
  } catch {
    return false;
  }
}

export async function friendRequestCardVisible(
  s: ProductHarness,
  actorId: string,
  fromUsername: string
): Promise<boolean> {
  await onInbox(s, actorId);
  const ui = await actorUi(s, actorId);
  return await ui
    .get(Handles.notificationsFriendRequestCard(actorUsername(s, fromUsername)))
    .isVisible();
}

export async function friendRequestCardText(
  s: ProductHarness,
  actorId: string,
  fromUsername: string
): Promise<string | null> {
  await onInbox(s, actorId);
  const ui = await actorUi(s, actorId);
  const card = ui.get(
    Handles.notificationsFriendRequestCard(actorUsername(s, fromUsername))
  );
  return (await card.isVisible()) ? await card.text() : null;
}

export async function addFriendOffered(
  s: ProductHarness,
  actorId: string,
  username: string
): Promise<boolean> {
  try {
    const ui = await actorUi(s, actorId);
    await focus(ui);
    return await ui
      .get(Handles.friendAdd(actorUsername(s, username)))
      .isVisible();
  } catch {
    return false;
  }
}

export async function readFriendsCount(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  try {
    const ui = await actorUi(s, actorId);
    await focus(ui);
    if (
      !(await ui.get(Handles.tabProfile).isVisible()) &&
      (await ui.get(Handles.navBack).isVisible())
    ) {
      await ui.get(Handles.navBack).tap({ timeoutMs: 2_000 });
    }
    await ui.get(Handles.tabProfile).tap({ timeoutMs: 2_000 });
    const count = ui.get(Handles.profileFriendsCount);
    await count.expect.visible({ timeoutMs: 5_000 });
    const text = await count.text();
    return text === null ? null : text.trim();
  } catch {
    return null;
  }
}

async function handleVisible(
  s: ProductHarness,
  actorId: string,
  handle: string
): Promise<boolean> {
  try {
    const ui = await actorUi(s, actorId);
    await focus(ui);
    return await ui.get(handle).isVisible();
  } catch {
    return false;
  }
}

async function handleText(
  s: ProductHarness,
  actorId: string,
  handle: string
): Promise<string | null> {
  try {
    const ui = await actorUi(s, actorId);
    await focus(ui);
    const text = await ui.get(handle).text();
    return text === null ? null : text.trim();
  } catch {
    return null;
  }
}

export async function friendLiveBadgeVisible(
  s: ProductHarness,
  actorId: string,
  hostAccountId: string
): Promise<boolean> {
  const ui = s.actors.get(actorId)?.ui;
  if (ui === undefined) return false;
  return await ui.get(Handles.friendLiveSpace(hostAccountId)).isVisible();
}

export async function personProfileShown(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  return await handleText(s, actorId, Handles.friendUserUsername);
}

function isRequestCooldown(text: string | null): boolean {
  return (
    text?.includes('Please wait before sending another friend request.') ===
    true
  );
}

export async function recentDeclineRefusalShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return isRequestCooldown(await handleText(s, actorId, 'toast'));
}

export async function friendStatusShown(
  s: ProductHarness,
  actorId: string,
  username: string
): Promise<boolean> {
  return await handleVisible(
    s,
    actorId,
    Handles.friendStatusFriends(actorUsername(s, username))
  );
}

export async function confirmOffered(
  s: ProductHarness,
  actorId: string,
  fromUsername: string
): Promise<boolean> {
  return await handleVisible(
    s,
    actorId,
    Handles.friendConfirm(actorUsername(s, fromUsername))
  );
}

export async function withdrawOffered(
  s: ProductHarness,
  actorId: string,
  toUsername: string
): Promise<boolean> {
  await showKnownPerson(s, actorId, toUsername);
  return await handleVisible(
    s,
    actorId,
    Handles.friendCancel(actorUsername(s, toUsername))
  );
}

export async function askOffered(
  s: ProductHarness,
  actorId: string,
  username: string
): Promise<boolean> {
  return await handleVisible(
    s,
    actorId,
    Handles.friendAdd(actorUsername(s, username))
  );
}

export async function unblockOffered(
  s: ProductHarness,
  actorId: string,
  username: string
): Promise<boolean> {
  return await handleVisible(
    s,
    actorId,
    Handles.friendUnblock(actorUsername(s, username))
  );
}

export async function friendsEmptyShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return await handleVisible(s, actorId, Handles.friendsEmpty);
}

export async function togetherBadgeText(
  s: ProductHarness,
  viewer: string
): Promise<string | null> {
  const badge = (await actorUi(s, viewer)).get('achievement-together');
  return (await badge.isVisible()) ? badge.text() : null;
}
