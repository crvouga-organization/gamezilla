import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { catalogueLoadServers } from '@product/puzzle-catalogue-server/catalogue-load-server';
import { gamePuzzleServers } from '@product/game-puzzle-shared/puzzle-sub-server';
import { createGameSessionServer } from '@product/game-session-server/sub-server';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import type { SubServer } from '@product/app-module-shared/server';
import {
  type AppSubServerDeps,
  appSubServerCore,
} from './app-sub-servers-core';

export type { AppSubServerDeps } from './app-sub-servers-core';
export { TURN_GAMES };

export function gameAppSubServers(
  deps: AppSubServerDeps
): readonly SubServer[] {
  return [
    ...gamePuzzleServers(GAME_DEFINITIONS),
    ...catalogueLoadServers(TURN_GAMES),
    createGameSessionServer(deps.rooms, TURN_GAMES),
  ];
}

export function appSubServers(deps: AppSubServerDeps): readonly SubServer[] {
  const core = appSubServerCore(deps);
  return [...core.beforeGames, ...gameAppSubServers(deps), ...core.afterGames];
}
