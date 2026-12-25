import { defineGame } from '@product/game-session-shared/game-definition';
import { relayRoom } from './relay-room';
import { sokobanPuzzleContent } from './sokoban-puzzle-content';

export const sokobanGameShared = defineGame({
  id: 'sokoban',
  own: relayRoom,
  puzzleContent: sokobanPuzzleContent,
});
