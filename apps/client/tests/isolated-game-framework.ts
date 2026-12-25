import { createTurnGames } from '@platform/turn-game-shared/game-rules';

export { defineGameClient } from '@product/game-menu-client/game-client';
export { GameMenu } from '@product/game-menu-client/game-menu';
export const games = createTurnGames([]);
