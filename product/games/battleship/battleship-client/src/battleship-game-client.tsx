import { Trans } from '@platform/lingui-solid-client/macro';
import { battleshipGameShared } from '@product/battleship-shared/battleship-game';
import { defineGameClient } from '@product/game-menu-client/game-client';
import { battleshipLesson } from './battleship-lesson';
import {
  battleshipPresentation,
  loadBattleshipBoards,
} from './battleship-presentation';
import { battleshipSettings } from './battleship-settings';

export const battleshipGameClient = defineGameClient({
  shared: battleshipGameShared,
  title: 'Battleship',
  caption: 'Sink the hidden fleet, play friends or bots',
  subtitle: () => (
    <Trans>Hide your fleet. Call your shots. Sink theirs first.</Trans>
  ),
  loadBoardAssets: loadBattleshipBoards,
  lesson: battleshipLesson,
  presentation: battleshipPresentation,
  settings: battleshipSettings,
});
