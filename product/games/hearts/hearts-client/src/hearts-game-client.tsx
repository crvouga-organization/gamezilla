import { Trans } from '@platform/lingui-solid-client/macro';
import { defineGameClient } from '@product/game-menu-client/game-client';
import { heartsGameShared } from '@product/hearts-shared/hearts-game';
import { DeferredHeartsBoard } from './hearts-frame';
import { heartsLesson } from './hearts-lesson';
import { heartsSettings } from './hearts-preferences';
import { heartsPresentation } from './hearts-presentation';

export const heartsGameClient = defineGameClient({
  shared: heartsGameShared,
  title: 'Hearts',
  caption: 'Avoid hearts and the queen of spades, four players',
  subtitle: () => <Trans>Duck the tricks. Dodge the queen. Lowest wins.</Trans>,
  loadBoardAssets: DeferredHeartsBoard.preload,
  lesson: heartsLesson,
  presentation: heartsPresentation,
  settings: heartsSettings,
});
