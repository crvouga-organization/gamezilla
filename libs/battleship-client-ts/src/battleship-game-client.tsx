import { battleshipGameShared } from '@libs/battleship-shared-ts/battleship-game';
import { defineGameClient } from '@libs/game-menu-client-ts/game-client';
import { defineCourse } from '@libs/how-to-play-client-ts/course';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { battleshipPresentation } from './battleship-presentation';
import { battleshipSettings } from './battleship-settings';

export const battleshipGameClient = defineGameClient({
  shared: battleshipGameShared,
  title: 'Battleship',
  caption: 'Sink the hidden fleet, play friends or bots',
  subtitle: () => (
    <Trans>Hide your fleet. Call your shots. Sink theirs first.</Trans>
  ),
  lesson: defineCourse(
    [
      'place-your-fleet',
      'find-a-ship',
      'sink-the-destroyer',
      'reverse-after-a-miss',
      'sink-the-cruiser',
      'finish-the-battleship',
      'cover-two-hits',
      'save-the-streak',
      'fire-a-salvo',
      'keep-ships-apart',
    ],
    async () => (await import('./battleship-lesson')).battleshipLesson
  ),
  presentation: battleshipPresentation,
  settings: battleshipSettings,
});
