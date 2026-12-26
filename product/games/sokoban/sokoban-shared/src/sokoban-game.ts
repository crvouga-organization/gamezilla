import { defineGame } from '@product/game-session-shared/game-definition';
import { relayRoom } from './relay-room';
import { sokobanPuzzlePacks } from './sokoban-puzzle-packs';

export const sokobanGameShared = defineGame({
  id: 'sokoban',
  own: relayRoom,
  puzzlePacks: sokobanPuzzlePacks,
});
