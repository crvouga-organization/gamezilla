import { defineGame } from '@product/game-session-shared/game-definition';
import { numberlinkPuzzleContent } from './numberlink-puzzle-content';

export const numberlinkGameShared = defineGame({
  id: 'numberlink',
  puzzleContent: numberlinkPuzzleContent,
});
