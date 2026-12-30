import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';
import { TOAST } from './avatar-actions';
import { backToProfileTab, NAV_WAIT_MS } from './profile-actions';

export async function readUsernameRules(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  const ui = await actorUi(s, actorId);
  const rules = ui.get('profile-username-rules');
  return (await rules.isVisible()) ? rules.text() : null;
}

async function readUsername(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  try {
    const ui = await actorUi(s, actorId);
    const raw = await ui.get(Handles.profileDisplayUsername).text();
    if (raw === null) return null;
    return raw.startsWith('@') ? raw.slice(1) : raw;
  } catch {
    return null;
  }
}

export async function readToastText(
  s: ProductHarness,
  actorId: string
): Promise<string> {
  const toast = (await actorUi(s, actorId)).get(TOAST);
  return (await toast.isVisible()) ? ((await toast.text()) ?? '') : '';
}

export async function readUsernameSaveFace(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  try {
    await bringToFront(s, actorId);
    const ui = await actorUi(s, actorId);
    const saved = ui.get(Handles.profileUsernameSaved);
    if (await saved.isVisible()) return saved.text();
    const pending = ui.get(Handles.profileUsernamePending);
    if (await pending.isVisible()) return pending.text();
    const save = ui.get(Handles.profileUsernameSave);
    const face = (await save.isVisible())
      ? (await save.text())?.trim()
      : undefined;
    return (await readUsernameSharedRefusalFace(s, actorId)) ?? face ?? null;
  } catch {
    return null;
  }
}

async function readUsernameSharedRefusalFace(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  const refusal = (await actorUi(s, actorId)).get(
    Handles.profileUsernameRefusal
  );
  if (!(await refusal.isVisible())) return null;
  const text = await refusal.text();
  return (
    ['Username is taken', 'That username is not allowed'].find((label) =>
      text?.includes(label)
    ) ??
    text?.trim() ??
    null
  );
}

export async function usernameWaitingToShareShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  await bringToFront(s, actorId);
  const ui = await actorUi(s, actorId);
  if (!(await ui.get(Handles.profileDisplayUsername).isVisible()))
    await backToProfileTab(ui);
  return ui.get(Handles.profileUsernamePending).isVisible();
}

export async function readProfileTabUsername(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  try {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.tabProfile).tap({ timeoutMs: 2_000 });
    return await readUsername(s, actorId);
  } catch {
    return null;
  }
}

export async function readProfileUsernameShown(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  try {
    await bringToFront(s, actorId);
    const ui = await actorUi(s, actorId);
    if (!(await ui.get(Handles.profileDisplayUsername).isVisible()))
      await backToProfileTab(ui);
    return await readUsername(s, actorId);
  } catch {
    return null;
  }
}

export type SavedAvatar = {
  readonly seed: string | null;
  readonly styleLabel: string | null;
  readonly traitShown: boolean;
};

export async function readSavedAvatar(
  s: ProductHarness,
  actorId: string
): Promise<SavedAvatar | null> {
  try {
    const ui = await actorUi(s, actorId);
    if (!(await ui.get(Handles.profileAvatarSeed).isVisible())) {
      await backToProfileTab(ui);
      await ui.get(Handles.profileEdit).tap({ timeoutMs: NAV_WAIT_MS });
      await ui.get(Handles.profileEditAvatar).tap({ timeoutMs: NAV_WAIT_MS });
    }
    const avatar = {
      seed: await ui.get(Handles.profileAvatarSeed).text(),
      styleLabel: await ui.get(Handles.profileAvatarStyle).text(),
      traitShown: await ui.get(Handles.profileAvatarTrait).isVisible(),
    };
    await ui.get(Handles.profileAvatarCancel).tap({ timeoutMs: NAV_WAIT_MS });
    await backToProfileTab(ui);
    return avatar;
  } catch {
    return null;
  }
}
