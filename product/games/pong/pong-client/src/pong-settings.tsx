import { t } from '@lingui/core/macro';
import { preferencesGroup } from '@product/game-menu-client/game-preferences';
import type { GameSettings } from '@product/game-menu-client/game-settings';
import { courtNames, dragSensitivity, serveBanner } from './pong-preferences';

export const pongSettings: GameSettings = {
  caption: () => t`Controls and court`,
  rows: [
    {
      key: 'controls',
      title: () => t`Controls`,
      caption: () => t`How your paddle follows your finger or mouse`,
      opens: preferencesGroup([dragSensitivity]),
    },
    {
      key: 'court',
      title: () => t`Court`,
      caption: () => t`What the court shows while you play`,
      opens: preferencesGroup([serveBanner, courtNames]),
    },
  ],
};
