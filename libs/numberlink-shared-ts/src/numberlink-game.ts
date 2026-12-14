import { defineGame } from '@libs/game-session-shared-ts/game-definition';
import { crossroads } from './numberlink-crossroads';
import { numberlinkPuzzleContent } from './numberlink-puzzle-content';

export const numberlinkGameShared = defineGame({
  id: 'numberlink',
  puzzleContent: { ...numberlinkPuzzleContent, starterPacks: [crossroads] },
});
