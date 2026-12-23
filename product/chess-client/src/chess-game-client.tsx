import { chessGameShared } from '@product/chess-game-shared/chess-game';
import { chessPuzzlesClient } from '@product/chess-puzzle-client/chess-puzzles-client';
import { defineGameClient } from '@product/game-menu-client/game-client';
import { Trans } from '@platform/lingui-solid-client/macro';
import { chessPresentation, loadChessBoard } from './chess-game-presentation';
import { chessLesson } from './chess-lesson';
import { chessSettings } from './chess-settings';

export const chessGameClient = defineGameClient({
  shared: chessGameShared,
  title: 'Chess',
  caption: 'Puzzles, stats, and game sessions',
  subtitle: () => <Trans>Choose how you want to play.</Trans>,
  lesson: chessLesson,
  loadBoardAssets: loadChessBoard,
  presentation: chessPresentation,
  puzzles: chessPuzzlesClient,
  quickActions: ['puzzles', 'matchmaking'],
  settings: chessSettings,
});
