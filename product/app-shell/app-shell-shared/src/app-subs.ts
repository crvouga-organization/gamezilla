import { ACCOUNT_PRIVACY_SUB } from '@product/account-privacy-shared/sub';
import { CLIENT_CONFIG_SUB } from '@product/app-config-shared/sub';
import { AUTH_SUB } from '@product/auth-shared/sub';
import { BILLING_SUB } from '@product/billing-shared/sub';
import { FRIENDS_SUB } from '@product/friends-shared/sub';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { catalogueLoadSubs } from '@product/puzzle-import-shared/catalogue-load-sub';
import { gamePuzzleSubs } from '@product/game-puzzle-shared/sub';
import { createGameSessionSub } from '@product/game-session-app-module-shared/sub';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { NOTIFICATIONS_SUB } from '@product/notifications-shared/sub';
import { OBSERVATORY_SUB } from '@product/observatory-shared/sub';
import { PERMISSIONS_SUB } from '@product/permissions-shared/sub';
import { PROFILE_SUB } from '@product/profile-shared/sub';
import { SPACES_SUB } from '@product/spaces-shared/sub';
import { composeSubs } from '@product/app-module-shared/compose';
import type { SubManifest } from '@product/app-module-shared/manifest';
import { SYNTHETIC_POPULATION_SUB } from '@product/synthetic-population-shared/sub';

export const APP_SUBS: readonly SubManifest[] = [
  AUTH_SUB,
  ACCOUNT_PRIVACY_SUB,
  PROFILE_SUB,
  CLIENT_CONFIG_SUB,
  SPACES_SUB,
  FRIENDS_SUB,
  NOTIFICATIONS_SUB,
  ...gamePuzzleSubs(GAME_DEFINITIONS),
  ...catalogueLoadSubs(TURN_GAMES),
  createGameSessionSub(TURN_GAMES.games),
  BILLING_SUB,
  PERMISSIONS_SUB,
  SYNTHETIC_POPULATION_SUB,
  OBSERVATORY_SUB,
];

export const APP = composeSubs(APP_SUBS);
