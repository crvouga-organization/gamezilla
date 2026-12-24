import { gameSystem } from '@libs/game-session-harness-ts/game-system';
import { HARNESS_GAMES } from '@libs/games-harness-ts/harness-games';
import { OBSERVATORY_HARNESS_SLICE } from '@libs/observatory-actions-harness-ts/observatory-harness-slice';

export const OBSERVATORY_SYSTEM = gameSystem('observatory', HARNESS_GAMES, {
  beside: [OBSERVATORY_HARNESS_SLICE],
});
