import { preferencesGroup } from '@libs/game-menu-client-ts/game-preferences';
import type { GameSettings } from '@libs/game-menu-client-ts/game-settings';
import { t } from '@lingui/core/macro';
import {
  bonusLabels,
  confirmMoves,
  lastMove,
  tilePoints,
  wordStrength,
} from './word-tiles-preferences';

export const wordTilesSettings: GameSettings = {
  caption: () => t`Tile points, bonus labels, move confirmation, word strength`,
  rows: [
    {
      key: 'board',
      title: () => t`Board`,
      caption: () => t`Tile points, bonus labels, last move`,
      opens: preferencesGroup([tilePoints, bonusLabels, lastMove]),
    },
    {
      key: 'gameplay',
      title: () => t`Gameplay`,
      caption: () => t`Confirm before you play or pass, word strength meter`,
      opens: preferencesGroup([confirmMoves, wordStrength]),
    },
  ],
};
