import { composeSubs } from '@product/app-module-shared/compose';
import type { SubManifest } from '@product/app-module-shared/manifest';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { gamePuzzleSubs } from '@product/game-puzzle-shared/sub';
import { createGameSessionSub } from '@product/game-session-app-module-shared/sub';
import { catalogueLoadSubs } from '@product/puzzle-import-shared/catalogue-load-sub';

import { CORE_SUBS } from './core-subs';
import { appRoster } from './sub-roster';

export const APP_SUBS: readonly SubManifest[] = appRoster({
  ...CORE_SUBS,
  'game-puzzle': gamePuzzleSubs(GAME_DEFINITIONS),
  'puzzle-catalogue': catalogueLoadSubs(TURN_GAMES),
  'game-session': createGameSessionSub(TURN_GAMES.games),
});

export const APP = composeSubs(APP_SUBS);
