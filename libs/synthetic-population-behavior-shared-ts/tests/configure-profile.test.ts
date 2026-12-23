import { expect, test } from 'bun:test';
import { configureProfile } from '@libs/synthetic-population-behavior-shared-ts/application-actions';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { stubDriver, stubNode } from './automation-driver';

const profile = {
  username: 'player',
  avatar: JSON.stringify({ style: 'micah', seed: 'player-seed' }),
};

function createProfileDriver(alreadySet: boolean) {
  let avatarReady = false;
  const tapped: string[] = [];
  const driver = stubDriver((id) =>
    stubNode({
      isVisible: () =>
        Promise.resolve(
          id === Handles.tabProfile ||
            (id === Handles.profileDisplayUsername && alreadySet) ||
            (id === Handles.profileEditAvatar && avatarReady)
        ),
      text: () =>
        Promise.resolve(
          id === Handles.profileDisplayUsername ? '@player' : 'player-seed'
        ),
      tap: () =>
        new Promise<void>((resolve) => {
          if (id === Handles.profileEditAvatar) expect(avatarReady).toBe(true);
          if (id === Handles.profileEdit) avatarReady = true;
          if (id === Handles.profileUsernameCancel) avatarReady = false;
          if (id === Handles.profileAvatarCancel) avatarReady = false;
          tapped.push(id);

          resolve();
        }),
      wait: (state, options) => {
        if (id !== Handles.profileEditAvatar) return Promise.resolve();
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
        return Promise.resolve();
      },
      clear: () => Promise.resolve(),
      input: () => Promise.resolve(),
      expect: {
        ...stubNode({}).expect,
        text: (value) =>
          new Promise<void>((resolve) => {
            expect(id).toBe(Handles.profileUsernameSaved);
            expect(value).toBe('Saved');

            resolve();
          }),
      },
    })
  );
  return { driver, tapped, isAvatarReady: () => avatarReady };
}

test.each([true, false])(
  'profile setup waits for navigation before opening the avatar editor (username already set: %s)',
  async (alreadySet) => {
    const { driver, tapped, isAvatarReady } = createProfileDriver(alreadySet);
    await configureProfile(driver, profile);
    expect(isAvatarReady()).toBe(true);
    expect(tapped.filter((id) => id === Handles.profileEdit)).toHaveLength(1);
    expect(tapped.slice(-4)).toEqual([
      Handles.profileEditAvatar,
      Handles.profileAvatarCancel,
      Handles.navBack,
      Handles.tabSpaces,
    ]);
  }
);
