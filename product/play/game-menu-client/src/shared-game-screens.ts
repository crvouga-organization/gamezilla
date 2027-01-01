import { deferredComponent } from '@platform/async-client/deferred-component';
import { SHARED_MATCHMAKING_SCREEN } from '@product/game-matchmaking-shared/multiplayer-link';
import { PUZZLE_SCREEN } from '@product/game-puzzle-client/puzzle-screens';
import {
  VS_BOT_SCREEN,
  VS_HUMAN_SCREEN,
} from '@product/game-session-shared/game-session-state';
import { CLASSROOM_SCREEN } from '@product/spaces-shared/games';

export const MultiplayerScreen = deferredComponent(
  () => import('@product/game-matchmaking-client/multiplayer-screen')
);

export const PlayBotsScreen = deferredComponent(
  () => import('@product/game-session-client/play-bots-screen'),
  'PlayBotsScreen'
);
export const PlayFriendScreen = deferredComponent(
  () => import('@product/game-session-client/play-friend-screen'),
  'PlayFriendScreen'
);
export const DeferredPuzzleFeedPlay = deferredComponent(
  () => import('@product/game-puzzle-client/puzzle-feed-play-screen'),
  'PuzzleFeedPlayScreen'
);
export const DeferredDailyPuzzlePlay = deferredComponent(
  () => import('@product/game-puzzle-client/puzzle-feed-play-screen'),
  'DailyPuzzlePlayScreen'
);
export const DeferredPuzzleChallenge = deferredComponent(
  () => import('@product/game-puzzle-client/puzzle-challenge-screen'),
  'PuzzleChallengeScreen'
);

export function preloadPlayScreens(): Promise<unknown> {
  return Promise.all([PlayBotsScreen.preload(), PlayFriendScreen.preload()]);
}

export const GameSettingsScreen = deferredComponent(
  () => import('./game-settings-screen'),
  'GameSettingsScreen'
);

export const PuzzlePacksExperience = deferredComponent(
  () => import('@product/game-puzzle-client/puzzle-packs-experience'),
  'PuzzlePacksExperience'
);

export const SHARED_GAME_SCREEN = {
  puzzlePacksHome: 'puzzle-library',
  puzzleBuildHome: 'puzzle-build',
  puzzleHistoryHome: 'puzzle-history',
  puzzleFeedHome: PUZZLE_SCREEN.puzzleFeed,
  puzzleDaily: PUZZLE_SCREEN.daily,
  puzzleSprint: PUZZLE_SCREEN.sprint,
  puzzleSurvival: PUZZLE_SCREEN.survival,
  puzzleStats: PUZZLE_SCREEN.stats,
  puzzleReview: PUZZLE_SCREEN.review,
  vsHuman: VS_HUMAN_SCREEN,
  vsBot: VS_BOT_SCREEN,
  matchmakingHome: SHARED_MATCHMAKING_SCREEN,
  tournaments: 'tournaments',
  historyHome: 'history',
  historyGames: 'game-history',
  settings: 'settings',
  classroom: CLASSROOM_SCREEN,
} as const;
