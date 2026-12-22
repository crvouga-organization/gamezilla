import { defineGameClient } from '@libs/game-menu-client-ts/game-client';
import { heartsGameShared } from '@libs/hearts-shared-ts/hearts-game';
import { defineCourse } from '@libs/how-to-play-client-ts/course';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { heartsSettings } from './hearts-preferences';
import { heartsPresentation } from './hearts-presentation';

export const heartsGameClient = defineGameClient({
  shared: heartsGameShared,
  title: 'Hearts',
  caption: 'Avoid hearts and the queen of spades, four players',
  subtitle: () => <Trans>Duck the tricks. Dodge the queen. Lowest wins.</Trans>,
  lesson: defineCourse(
    [
      'lead-the-trick',
      'follow-suit',
      'duck-under-a-high-card',
      'dump-the-queen',
      'avoid-taking-hearts',
      'duck-a-heart-lead',
      'spot-hearts',
      'stop-the-moon',
      'price-the-last-trick',
    ],
    async () => (await import('./hearts-lesson')).heartsLesson
  ),
  presentation: heartsPresentation,
  settings: heartsSettings,
});
