import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';

export const gameRegistry = GAME_DEFINITIONS;
export const gameIds = gameRegistry.map((game) => game.id);
