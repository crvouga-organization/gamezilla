import { createTurnGames } from '@platform/turn-game-shared/game-rules';

export { defineGameClient } from '@product/game-menu-client/game-client';
export { SPACE_MODE_DEFINITIONS } from '@product/game-menu-client/space-modes';
export const games = createTurnGames([]);
