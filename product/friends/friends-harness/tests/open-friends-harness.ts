import { ACCOUNT_PRIVACY_HARNESS_SLICE } from '@product/account-privacy-harness/account-privacy-harness-slice';
import { BILLING_HARNESS_SLICE } from '@product/billing-harness/billing-harness-slice';
import { FRIENDS_HARNESS_SLICE } from '@product/friends-harness/friends-harness-slice';
import { FRIENDS_BLOCK_RELATION } from '@product/friends-shared/block-relation';
import { multiplayerGames } from '@product/game-matchmaking-shared/multiplayer-tables';
import { puzzleContentCompletions } from '@product/game-puzzle-shared/attempt-tables';
import {
  puzzleContentPublications,
  puzzleContentRevisions,
} from '@product/game-puzzle-shared/content-tables';
import { puzzleFeedRatingEventsTable } from '@product/game-puzzle-shared/puzzle-tables';
import { lessonCompletions } from '@product/game-session-app-module-shared/lesson-completions';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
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
      {
        name: 'game-session',
        sub: {
          name: 'profile-activity',
          tables: [
            multiplayerGames,
            finishedSessions,
            lessonCompletions,
            puzzleContentCompletions,
            puzzleContentPublications,
            puzzleContentRevisions,
            puzzleFeedRatingEventsTable,
          ],
          privacyExclusions: {
            chess_multiplayer_games: 'catalogue',
            game_finished_sessions: 'catalogue',
            game_lesson_completions: 'catalogue',
            puzzle_content_completions: 'catalogue',
            puzzle_content_publications: 'catalogue',
            puzzle_content_revisions: 'catalogue',
            chess_puzzle_rating_events: 'catalogue',
          },
          topicMap: {},
          queries: [],
          mutations: async () => [],
        },
      },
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
