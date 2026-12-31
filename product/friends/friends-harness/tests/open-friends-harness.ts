import {
  ACCOUNT_PRIVACY_HARNESS_SLICE,
  privacyStore,
} from '@product/account-privacy-harness/account-privacy-harness-slice';
import { BILLING_HARNESS_SLICE } from '@product/billing-harness/billing-harness-slice';
import { FRIENDS_HARNESS_SLICE } from '@product/friends-harness/friends-harness-slice';
import { FRIENDS_BLOCK_RELATION } from '@product/friends-shared/block-relation';
import { GAME_PUZZLE_SUB } from '@product/game-puzzle-shared/sub';
import { createGameSessionSub } from '@product/game-session-app-module-shared/sub';
import { NOTIFICATIONS_HARNESS_SLICE } from '@product/notifications-harness/notifications-harness-slice';
import { PROFILE_HARNESS_SLICE } from '@product/profile-harness/profile-harness-slice';
import { SEARCH_HARNESS_SLICE } from '@product/search-harness/search-harness-slice';
import { spacesHarnessSlice } from '@product/spaces-harness/spaces-harness-slice';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import type { OpenHarnessOptions } from '@product/test-world-harness/mode';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness as openSystemHarness } from '@product/test-world-harness/open-harness';
import {
  composeHarnessSlices,
  type HarnessSlice,
} from '@product/test-world-harness/slices';

export function friendsSystem(notifications: HarnessSlice) {
  return defineProductSystem(
    composeHarnessSlices('friends', [
      ACCOUNT_PRIVACY_HARNESS_SLICE,
      PROFILE_HARNESS_SLICE,
      spacesHarnessSlice({
        games: [],
        clients: [],
        blocks: FRIENDS_BLOCK_RELATION,
      }),
      FRIENDS_HARNESS_SLICE,
      { name: 'game-session', sub: privacyStore(createGameSessionSub([])) },
      { name: 'game-puzzle', sub: privacyStore(GAME_PUZZLE_SUB) },
      notifications,
      SEARCH_HARNESS_SLICE,
      BILLING_HARNESS_SLICE,
    ])
  );
}

export const FRIENDS_SYSTEM = friendsSystem(NOTIFICATIONS_HARNESS_SLICE);

export function openHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openSystemHarness(FRIENDS_SYSTEM, options);
}
