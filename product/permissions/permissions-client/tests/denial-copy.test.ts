import { describe, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import {
  denialReasonTitle,
  unlockCopy,
} from '@product/permissions-client/unlock-copy';
import {
  type AppPermission,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';

const HELD_BY_EVERYONE_WHO_CAN_ASK: ReadonlySet<AppPermission> = new Set([
  PERMISSION.friendsUse,
  PERMISSION.peopleSearch,
  PERMISSION.notificationsReceive,
  PERMISSION.profileDeleteAccount,
  PERMISSION.profileExportData,
  PERMISSION.profileEdit,
  PERMISSION.profileReact,
  PERMISSION.friendsCancelRequest,
  PERMISSION.friendsAnswerRequest,
  PERMISSION.matchmakingUse,
  PERMISSION.matchmakingView,
  PERMISSION.matchmakingStop,
  PERMISSION.matchmakingChangeRange,
  PERMISSION.gameMultiplayerPlay,
  PERMISSION.gameMultiplayerResign,
  PERMISSION.puzzlesPlay,
  PERMISSION.puzzlesCustomizeFeed,
  PERMISSION.puzzlesCreateContent,
  PERMISSION.puzzlesReadOwnContent,
  PERMISSION.spacesStart,
  PERMISSION.spacesCreate,
]);

const refs = DEFAULT_PERMISSION_POLICY.unlockRefs ?? {};

describe('what a refused action says', () => {
  test('every refusal the policy words has its words', () => {
    renderWithI18n(() => null);
    const missing = Object.values(refs)
      .flatMap((reasons) => Object.values(reasons))
      .flatMap((entry) => [entry?.titleKey, entry?.bodyKey])
      .filter((key) => key !== undefined && unlockCopy(key) === undefined);
    expect(missing).toEqual([]);
  });

  test('a permission somebody can lack never falls back to a bare “Not available”', () => {
    const silent = Object.values(PERMISSION).filter(
      (permission) =>
        !HELD_BY_EVERYONE_WHO_CAN_ASK.has(permission) &&
        refs[permission]?.not_granted?.bodyKey === undefined
    );
    expect(silent).toEqual([]);
    renderWithI18n(() => null);
    expect(denialReasonTitle(undefined)).toBe('Not available');
  });

  test('being blocked reads the same as a privacy choice', () => {
    const asked = [
      PERMISSION.friendsSendRequest,
      PERMISSION.spacesInviteUser,
      PERMISSION.profileView,
      PERMISSION.profileViewPresence,
    ];
    for (const permission of asked) {
      const words = refs[permission];
      expect(words?.restricted).toBeDefined();
      expect(words?.restricted).toEqual(words?.not_granted);
    }
  });
});
