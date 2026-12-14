import { defineGame } from '@libs/game-session-shared-ts/game-definition';
import { relayRoom } from './relay-room';
import { sokobanPuzzleContent } from './sokoban-puzzle-content';
import { sokobanStarterPack } from './sokoban-starter-pack';

export const sokobanGameShared = defineGame({
  id: 'sokoban',
  own: relayRoom,
  puzzleContent: {
    ...sokobanPuzzleContent,
    starterPacks: [sokobanStarterPack],
  },
});
