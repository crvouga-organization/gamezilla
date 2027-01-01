import { t } from '@lingui/core/macro';
import { connectFourGameShared } from '@product/connect-four-shared/connect-four-game';
import { defineGameClient } from '@product/game-menu-client/game-client';
import { DeferredConnectFourBoard } from './connect-four-frame';
import { connectFourLesson } from './connect-four-lesson';
import { connectFourSettings } from './connect-four-preferences';
import { connectFourPresentation } from './connect-four-presentation';

export const connectFourGameClient = defineGameClient({
  shared: connectFourGameShared,
  title: 'Connect Four',
  caption: 'Connect four discs, play friends or bots',
  subtitle: () => t`Drop a disc. Connect four. Plan your next turn.`,
  loadBoardAssets: DeferredConnectFourBoard.preload,
  lesson: connectFourLesson,
  presentation: connectFourPresentation,
  quickActions: ['matchmaking'],
  settings: connectFourSettings,
});
