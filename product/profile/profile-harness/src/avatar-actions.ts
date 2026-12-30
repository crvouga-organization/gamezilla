import {
  STYLE_KEYS,
  type StyleKey,
  styleLabel,
} from '@product/profile-shared/dicebear-styles';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';

export const TOAST = 'toast';

export const openAvatarEditor = scenarioAction({
  name: 'openAvatarEditor',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.profileEditAvatar).tap();
    await ui.get(Handles.profileAvatarSeed).expect.visible();
    await ui.get(Handles.profileAvatarStyle).expect.visible();
  },
});

export const setAvatarSeed = scenarioAction({
  name: 'setAvatarSeed',
  act: async (s, actorId: string, seed: string) => {
    const ui = await actorUi(s, actorId);
    const input = ui.get(Handles.profileAvatarSeed);
    await input.expect.visible();
    await input.clear();
    await input.input(seed);
  },
});

function styleKeyForLabel(label: string): StyleKey {
  const key = STYLE_KEYS.find((candidate) => styleLabel(candidate) === label);
  if (key === undefined)
    throw new Error(`no avatar style is labelled "${label}"`);
  return key;
}

export const setAvatarStyle = scenarioAction({
  name: 'setAvatarStyle',
  act: async (s, actorId: string, label: string) => {
    const ui = await actorUi(s, actorId);
    await s.session.waitForIdle();
    await ui.get(Handles.profileAvatarStyle).tap();
    await ui.get(Handles.profileAvatarStyleSearch).input(label);
    await ui
      .get(Handles.profileAvatarStyleOption(styleKeyForLabel(label)))
      .tap();
    await ui.get(Handles.profileAvatarStyle).expect.visible();
  },
});

export const saveAvatar = scenarioAction({
  name: 'saveAvatar',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.profileAvatarSave).tap();
    await ui.get(TOAST).expect.text('Saved');
  },
});

export const leaveAvatarEditor = scenarioAction({
  name: 'leaveAvatarEditor',
  act: async (
    s,
    actorId: string,
    from: 'profile' | 'editor menu' = 'editor menu'
  ) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.profileAvatarCancel).tap();
    await ui
      .get(from === 'profile' ? Handles.profileEdit : Handles.profileEditAvatar)
      .expect.visible();
  },
});

export const cancelAvatarEdits = scenarioAction({
  name: 'cancelAvatarEdits',
  act: async (s, actorId: string, discard: boolean) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.profileAvatarCancel).tap();
    if (!discard) {
      await ui.get(Handles.profileAvatarDiscardKeep).tap();
      await ui.get(Handles.profileAvatarDiscardKeep).expect.hidden();
      await ui.get(Handles.profileAvatarSeed).expect.visible();
      return;
    }
    await ui.get(Handles.profileAvatarDiscardConfirm).tap();
    await ui.get(Handles.profileEditAvatar).expect.visible();
  },
});
