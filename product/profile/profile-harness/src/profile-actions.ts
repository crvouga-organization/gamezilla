import { Handles } from '@product/test-ids-shared/handles';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import {
  expectShellShown,
  minimizeSpace,
  spaceBarShown,
} from '@product/test-world-harness/driver-gestures';
import {
  cancelAvatarEdits,
  leaveAvatarEditor,
  openAvatarEditor,
  saveAvatar,
  setAvatarSeed,
  setAvatarStyle,
} from './avatar-actions';
import { openProfileAddress, pressProfileControl } from './profile-direct-open';
import {
  startAllowingUsername,
  stopAllowingUsername,
} from './team-rule-actions';

type ActorUi = Awaited<ReturnType<typeof actorUi>>;

export const NAV_WAIT_MS = 2_000;
const MAX_BACK_STEPS = 4;

export async function backToProfileTab(ui: ActorUi): Promise<void> {
  await expectShellShown(ui);
  for (let step = 0; step < MAX_BACK_STEPS; step += 1) {
    if (await ui.get(Handles.profileEdit).isVisible()) return;
    if (await ui.get(Handles.profileUsernameCancel).isVisible()) {
      await ui
        .get(Handles.profileUsernameCancel)
        .tap({ timeoutMs: NAV_WAIT_MS });
    } else if (await ui.get(Handles.tabProfile).isVisible()) {
      await ui.get(Handles.tabProfile).tap({ timeoutMs: NAV_WAIT_MS });
    } else if (await spaceBarShown(ui)) {
      await minimizeSpace(ui, NAV_WAIT_MS);
    } else if (await ui.get(Handles.navBack).isVisible()) {
      await ui.get(Handles.navBack).tap({ timeoutMs: NAV_WAIT_MS });
    } else {
      await ui.get(Handles.tabProfile).tap();
    }
  }
  await ui.get(Handles.profileEdit).expect.visible();
}

export const openProfileEdit = scenarioAction({
  name: 'openProfileEdit',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    if (!(await ui.get(Handles.profileEditUsername).isVisible())) {
      await backToProfileTab(ui);
      await ui.get(Handles.profileEdit).tap();
    }
    await ui.get(Handles.profileEditUsername).expect.visible();
    await ui.get(Handles.profileEditAvatar).expect.visible();
  },
});

export const setUsername = scenarioAction({
  name: 'setUsername',
  act: async (s, actorId: string, username: string) => {
    const ui = await actorUi(s, actorId);
    await s.session.waitForIdle();
    await ui.get(Handles.profileEditUsername).tap();
    const input = ui.get(Handles.profileUsernameInput);
    await input.expect.visible();
    await input.clear();
    await input.input(username);
    await ui.get(Handles.profileUsernameSave).tap();
    await ui.get(Handles.profileUsernameSaved).expect.text('Saved');
    await ui.get(Handles.profileUsernameCancel).tap();
    await ui.get(Handles.profileEditUsername).expect.visible();
    await ui.get(Handles.navBack).tap();
    await ui.get(Handles.profileEdit).expect.visible();
  },
});

export const openProfileAvatarShortcut = scenarioAction({
  name: 'openProfileAvatarShortcut',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await backToProfileTab(ui);
    await ui.get('profile-change-avatar').tap();
    await ui.get(Handles.profileAvatarSeed).expect.visible();
  },
});

const SAVE_WAIT_MS = 10_000;

export const submitUsername = scenarioAction({
  name: 'submitUsername',
  act: async (s, actorId: string, username: string) => {
    const ui = await actorUi(s, actorId);
    await s.session.waitForIdle();
    if (!(await ui.get(Handles.profileUsernameInput).isVisible())) {
      await ui.get(Handles.profileEditUsername).tap();
    }
    const input = ui.get(Handles.profileUsernameInput);
    await input.expect.visible();
    await input.clear();
    await input.input(username);
    await ui.get(Handles.profileUsernameSave).tap();
    await pollUntil(
      s,
      async () => {
        for (const handle of [
          Handles.profileUsernameRefusal,
          Handles.profileUsernamePending,
          Handles.profileUsernameSaved,
        ]) {
          if (await ui.get(handle).isVisible()) return true;
        }
        return null;
      },
      { maxMs: SAVE_WAIT_MS, description: 'username save settled' }
    );
  },
});

export const typeUsernameDraft = scenarioAction({
  name: 'typeUsernameDraft',
  act: async (s, actorId: string, username: string) => {
    const ui = await actorUi(s, actorId);
    await s.session.waitForIdle();
    await ui.get(Handles.profileEditUsername).tap();
    const input = ui.get(Handles.profileUsernameInput);
    await input.expect.visible();
    await input.clear();
    await input.input(username);
  },
});

export const openUsernameEditor = scenarioAction({
  name: 'openUsernameEditor',
  act: async (s, actorId: string) => {
    await Promise.resolve(openProfileEdit.act(s, actorId));
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.profileEditUsername).tap();
    await ui.get(Handles.profileUsernameInput).expect.visible();
  },
});

export const leaveUsernameEditor = scenarioAction({
  name: 'leaveUsernameEditor',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.profileUsernameCancel).tap();
    await ui.get(Handles.profileEditUsername).expect.visible();
    await ui.get(Handles.navBack).tap();
    await ui.get(Handles.profileEdit).expect.visible();
  },
});

export const PROFILE_HARNESS_ACTIONS = [
  openProfileEdit,
  setUsername,
  submitUsername,
  typeUsernameDraft,
  openUsernameEditor,
  cancelAvatarEdits,
  leaveUsernameEditor,
  openAvatarEditor,
  setAvatarSeed,
  setAvatarStyle,
  saveAvatar,
  leaveAvatarEditor,
  openProfileAvatarShortcut,
  openProfileAddress,
  pressProfileControl,
  stopAllowingUsername,
  startAllowingUsername,
];
