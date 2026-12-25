import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { gameSystem } from '@product/game-session-harness/game-system';
import { OBSERVATORY_HARNESS_SLICE } from '@product/observatory-actions-harness/observatory-harness-slice';

export const OBSERVATORY_SYSTEM = gameSystem('observatory', HARNESS_GAMES, {
  beside: [OBSERVATORY_HARNESS_SLICE],
});
