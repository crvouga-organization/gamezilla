import type {
  PuzzleCatalogueSource,
  PuzzleFeedCapability,
} from '@platform/turn-game-shared/game-puzzle-feed';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';

export const PUZZLE_NAMESPACE = 'puzzle-game/';

const rules: GameRules = {
  id: 'puzzle-game',
  recognizes: (position) => position === 'start',
  initial: () => 'start',
  play: () => null,
  replay: () => 'start',
  legal: () => [],
  canWin: () => false,
  moves: () => [],
};

const source: PuzzleCatalogueSource = {
  key: 'puzzle-test-file',
  name: 'puzzle test file',
  acceptsHeader: () => true,
  read: () => null,
};

const puzzles: PuzzleFeedCapability = {
  namespace: PUZZLE_NAMESPACE,
  content: { validate: () => ({ ok: true }) },
  marks: (_position, action) => ({ from: null, to: action }),
  isCell: () => true,
  source,
};

export const PUZZLE_TURN_GAMES = createTurnGames([
  { rules, capabilities: { puzzles } },
]);
