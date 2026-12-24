import { preferencesGroup } from '@product/game-menu-client/game-preferences';
import type { GameSettings } from '@product/game-menu-client/game-settings';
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
