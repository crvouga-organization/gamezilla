import { expect, test } from 'bun:test';
import { configureProfile } from '@libs/synthetic-population-behavior-shared-ts/application-actions';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { stubDriver, stubNode } from './automation-driver';

const profile = {
  username: 'player',
  avatar: JSON.stringify({ style: 'micah', seed: 'player-seed' }),
};

test.each([true, false])(
  'profile setup waits for navigation before opening the avatar editor (username already set: %s)',
  async (alreadySet) => {
    let avatarReady = false;
    const tapped: string[] = [];
    const driver = stubDriver((id) =>
      stubNode({
        isVisible: async () =>
          id === Handles.tabProfile ||
          (id === Handles.profileDisplayUsername && alreadySet) ||
          (id === Handles.profileEditAvatar && avatarReady),
        text: async () =>
          id === Handles.profileDisplayUsername ? '@player' : 'player-seed',
        tap: async () => {
          if (id === Handles.profileEditAvatar) expect(avatarReady).toBe(true);
          if (id === Handles.profileEdit) avatarReady = true;
          if (id === Handles.profileUsernameCancel) avatarReady = false;
          if (id === Handles.profileAvatarCancel) avatarReady = false;
          tapped.push(id);
        },
        wait: async (state, options) => {
          if (id !== Handles.profileEditAvatar) return;
          expect(state).toBe('visible');
          if (tapped.at(-1) === Handles.profileAvatarCancel) {
            expect(options?.visibleOr).toBeUndefined();
            avatarReady = true;
          } else if (alreadySet)
            expect(options?.visibleOr).toContain(Handles.profileEdit);
          else {
            expect(tapped.at(-1)).toBe(Handles.profileUsernameCancel);
            avatarReady = true;
          }
        },
        clear: async () => Promise.resolve(),
        input: async () => Promise.resolve(),
        expect: {
          ...stubNode({}).expect,
          text: async (value) => {
            expect(id).toBe(Handles.profileUsernameSaved);
            expect(value).toBe('Saved');
          },
        },
      })
    );
    await configureProfile(driver, profile);
    expect(avatarReady).toBe(true);
    expect(tapped.filter((id) => id === Handles.profileEdit)).toHaveLength(1);
    expect(tapped.slice(-4)).toEqual([
      Handles.profileEditAvatar,
      Handles.profileAvatarCancel,
      Handles.navBack,
      Handles.tabSpaces,
    ]);
  }
);
