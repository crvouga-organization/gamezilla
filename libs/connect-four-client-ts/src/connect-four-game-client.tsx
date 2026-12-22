import { connectFourGameShared } from '@libs/connect-four-shared-ts/connect-four-game';
import { defineGameClient } from '@libs/game-menu-client-ts/game-client';
import { defineCourse } from '@libs/how-to-play-client-ts/course';
import { t } from '@lingui/core/macro';
import { connectFourSettings } from './connect-four-preferences';
import { connectFourPresentation } from './connect-four-presentation';

export const connectFourGameClient = defineGameClient({
  shared: connectFourGameShared,
  title: 'Connect Four',
  caption: 'Connect four discs, play friends or bots',
  subtitle: () => t`Drop a disc. Connect four. Plan your next turn.`,
  lesson: defineCourse(
    [
      'drop-a-disc',
      'connect-four',
      'block-the-threat',
      'win-on-the-diagonal',
      'open-ends',
      'counterattack',
      'stacked-threats',
      'force-reply',
      'edge-finish',
      'odd-row',
      'crossing-lines',
      'connect-five-gap',
      'pop-out-defense',
    ],
    async () => (await import('./connect-four-lesson')).connectFourLesson
  ),
  presentation: connectFourPresentation,
  quickActions: ['matchmaking'],
  settings: connectFourSettings,
});
