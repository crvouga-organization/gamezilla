import { deferredComponent } from '@platform/async-client/deferred-component';

export { SHARED_GAME_SCREEN } from './space-mode-outlines';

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
