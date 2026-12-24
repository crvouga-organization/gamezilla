import { Trans } from '@platform/lingui-solid-client/macro';
import { preferencesGroup } from '@product/game-menu-client/game-preferences';
import type { GameSettings } from '@product/game-menu-client/game-settings';
import { holdToRepeat, largeBoardView, tapToStep } from './sokoban-preferences';

export const sokobanSettings: GameSettings = {
  caption: () => <Trans>Controls and board view</Trans>,
  rows: [
    {
      key: 'controls',
      title: () => <Trans>Controls</Trans>,
      caption: () => <Trans>Taps and held keys</Trans>,
      opens: preferencesGroup([holdToRepeat, tapToStep]),
    },
    {
      key: 'board',
      title: () => <Trans>Board</Trans>,
      caption: () => <Trans>How large boards open</Trans>,
      opens: preferencesGroup([largeBoardView]),
    },
  ],
};
