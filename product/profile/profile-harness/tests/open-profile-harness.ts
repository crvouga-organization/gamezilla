import { ACCOUNT_PRIVACY_HARNESS_SLICE } from '@product/account-privacy-harness/account-privacy-harness-slice';
import { BILLING_HARNESS_SLICE } from '@product/billing-harness/billing-harness-slice';
import { FRIENDS_SUB } from '@product/friends-shared/sub';
import { PUZZLE_CATALOGUE_SUB } from '@product/puzzle-import-shared/catalogue-load-sub';
import { GAME_PUZZLE_SUB } from '@product/game-puzzle-shared/sub';
import { createGameSessionSub } from '@product/game-session-app-module-shared/sub';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import type { OpenHarnessOptions } from '@product/test-world-harness/mode';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness as openSystemHarness } from '@product/test-world-harness/open-harness';
import { composeHarnessSlices } from '@product/test-world-harness/slices';
import { NOTIFICATIONS_SUB } from '@product/notifications-shared/sub';
import { PROFILE_HARNESS_SLICE } from '@product/profile-harness/profile-harness-slice';
import { SPACES_SUB } from '@product/spaces-shared/sub';

function privacyStore<T extends { readonly tables: unknown }>(sub: T) {
  return { ...sub, queries: [], sessionQueries: [], mutations: async () => [] };
}
export const PROFILE_SYSTEM = defineProductSystem(
  composeHarnessSlices('profile', [
    { name: 'spaces', sub: privacyStore(SPACES_SUB) },
    { name: 'friends', sub: privacyStore(FRIENDS_SUB) },
    { name: 'game-puzzle', sub: privacyStore(GAME_PUZZLE_SUB) },
    { name: 'puzzle-catalogue', sub: privacyStore(PUZZLE_CATALOGUE_SUB) },
    { name: 'notifications', sub: privacyStore(NOTIFICATIONS_SUB) },
    { name: 'game-session', sub: privacyStore(createGameSessionSub([])) },
    ACCOUNT_PRIVACY_HARNESS_SLICE,
    PROFILE_HARNESS_SLICE,
    BILLING_HARNESS_SLICE,
  ])
);

export function openHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openSystemHarness(PROFILE_SYSTEM, options);
}

const PROFILE_QUINT_SYSTEM = defineProductSystem({
  ...composeHarnessSlices('profile-quint', [
    {
      ...ACCOUNT_PRIVACY_HARNESS_SLICE,
      server: (deps) =>
        createAccountPrivacyServer(
          deps.app.accountPrivacy,
          deps.rooms,
          'on-demand'
        ),
    },
    PROFILE_HARNESS_SLICE,
    BILLING_HARNESS_SLICE,
  ]),
  authProvider: inhouseAuthProvider(10 * 365 * 86_400_000),
});

export function openQuintHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openSystemHarness(PROFILE_QUINT_SYSTEM, options);
}

import { createAccountPrivacyServer } from '@product/account-privacy-server/sub-server';
import { inhouseAuthProvider } from '@platform/sign-in-inhouse-server/inhouse-auth-provider';
