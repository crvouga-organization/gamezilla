import { describe, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { decideLimit, decideQuota } from '@platform/policy-shared/decision';
import { resolveSubject } from '@platform/policy-shared/resolve';
import {
  denialReasonTitle,
  unlockCopy,
  unlockCtaLabel,
} from '@product/permissions-client/unlock-copy';
import { createUnlockResolver } from '@product/permissions-client/use-permission-policy';
import {
  ACTION,
  type AppPermission,
  LIMIT,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import {
  buildPermissionPolicy,
  DEFAULT_PERMISSION_POLICY,
} from '@product/permissions-shared/permission-policy';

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

/** Picks a payment provider on the server. Nobody asks for it on a screen. */
const ASKED_ONLY_BY_THE_SERVER: ReadonlySet<AppPermission> = new Set([
  PERMISSION.billingUseTestProvider,
]);

const refs = DEFAULT_PERMISSION_POLICY.unlockRefs ?? {};

const policy = buildPermissionPolicy({
  usageLimits: {
    ratedPuzzles: { guest: 1, account: 2 },
    puzzleHints: { guest: 5, account: 15 },
    hostedSpaces: { guest: 1, account: 1 },
    matchedGames: { guest: 10, account: 15 },
  },
});
const free = resolveSubject(policy, { auth: 'verified', entitlement: 'none' });
const paid = resolveSubject(policy, {
  auth: 'verified',
  entitlement: 'active',
});
const unlock = createUnlockResolver(() => policy);

describe('usage guidance', () => {
  test('a configured puzzle or match limit never asks an account to sign in', () => {
    renderWithI18n(() => null);
    for (const decision of [
      decideQuota(policy, free, ACTION.puzzleRatedSolve, { used: 2, nowMs: 0 }),
      decideQuota(policy, paid, ACTION.matchedGameStart, {
        used: 15,
        nowMs: 0,
      }),
    ]) {
      const entry = unlock(decision);
      expect(unlockCtaLabel(entry?.ctaTarget)).toBe('View usage');
      expect(unlockCopy(entry?.bodyKey)).toContain('midnight UTC');
      expect(unlockCopy(entry?.bodyKey)).not.toMatch(/sign in|recharge/i);
    }
  });

  test('configured hint and hosting limits point to usage without an upgrade', () => {
    renderWithI18n(() => null);
    const hints = decideQuota(policy, free, ACTION.puzzleHintUse, {
      used: 15,
      nowMs: 0,
    });
    const entry = unlock(hints);
    expect(unlockCtaLabel(entry?.ctaTarget)).toBe('View usage');
    expect(unlockCopy(entry?.bodyKey)).toContain('midnight UTC');
    expect(unlockCopy(entry?.bodyKey)).not.toMatch(/Plus|sign in|recharge/i);
    const hosting = decideLimit(policy, free, LIMIT.hostedSpaces, 1);
    expect(unlock(hosting)?.ctaTarget).toBe('usage');
    expect(unlockCopy(unlock(hosting)?.bodyKey)).not.toMatch(
      /Plus|sign in|recharge/i
    );
  });

  test('cached quota and hosting prompts cannot send players to sign-up or billing', () => {
    renderWithI18n(() => null);
    expect(unlockCtaLabel('billing')).toBeUndefined();
    const legacy = createUnlockResolver(() => ({
      ...policy,
      unlockRefs: {
        [ACTION.matchedGameStart]: {
          quota_exhausted: { titleKey: 'limit', ctaTarget: 'signup' },
        },
        [LIMIT.hostedSpaces]: {
          limit_reached: { titleKey: 'hosting', ctaTarget: 'billing' },
        },
      },
    }));
    expect(
      legacy(
        decideQuota(policy, free, ACTION.matchedGameStart, {
          used: 15,
          nowMs: 0,
        })
      )?.ctaTarget
    ).toBe('usage');
    expect(
      legacy(decideLimit(policy, free, LIMIT.hostedSpaces, 1))?.ctaTarget
    ).toBe('usage');
  });
});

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
        !ASKED_ONLY_BY_THE_SERVER.has(permission) &&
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
