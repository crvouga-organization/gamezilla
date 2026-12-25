import { t } from '@lingui/core/macro';
import { preferencesGroup } from '@product/game-menu-client/game-preferences';
import type { GameSettings } from '@product/game-menu-client/game-settings';
import {
  aimingGuides,
  coordinates,
  shotAnimation,
} from './battleship-preferences';

export const battleshipSettings: GameSettings = {
  caption: () => t`Aiming, coordinates and animation`,
  rows: [
    {
      key: 'aiming',
      title: () => t`Aiming`,
      caption: () => t`Aiming guides`,
      opens: preferencesGroup([aimingGuides]),
    },
    {
      key: 'board',
      title: () => t`Board`,
      caption: () => t`Coordinates, shot animation`,
      opens: preferencesGroup([coordinates, shotAnimation]),
    },
  ],
};
