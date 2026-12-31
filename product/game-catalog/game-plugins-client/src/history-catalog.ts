import { chessVariant } from '@product/chess-root-client/chess-game-presentation';
import { historyOpening } from '@product/chess-root-client/chess-opening-lines';
import type { gameRegistry } from './game-registry';

const standard: (typeof gameRegistry)[number]['id'] = 'chess';

export const historyCatalog = {
  standard,
  opening: historyOpening,
  variant: chessVariant,
};
