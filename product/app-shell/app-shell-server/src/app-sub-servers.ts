import { TURN_GAMES } from '@libs/game-catalog-shared-ts/turn-games';
import { catalogueLoadServers } from '@libs/game-puzzle-server-ts/catalogue-load-server';
import { gamePuzzleServers } from '@libs/game-puzzle-shared-ts/puzzle-sub-server';
import { createGameSessionServer } from '@libs/game-session-server-ts/sub-server';
import { GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import type { SubServer } from '@libs/sub-shared-ts/server';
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
