import { defineGame } from '@product/game-session-shared/game-definition';
import { numberlinkPuzzlePacks } from './numberlink-puzzle-packs';

export const numberlinkGameShared = defineGame({
  id: 'numberlink',
  puzzlePacks: numberlinkPuzzlePacks,
});
