import { chessGameShared } from '@libs/chess-game-shared-ts/chess-game';
import { chessPuzzlesClient } from '@libs/chess-puzzle-client-ts/chess-puzzles-client';
import { defineGameClient } from '@libs/game-menu-client-ts/game-client';
import { defineCourse } from '@libs/how-to-play-client-ts/course';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { chessPresentation, loadChessBoard } from './chess-game-presentation';
import { chessSettings } from './chess-settings';

export const chessGameClient = defineGameClient({
  shared: chessGameShared,
  title: 'Chess',
  caption: 'Puzzles, stats, and game sessions',
  subtitle: () => <Trans>Choose how you want to play.</Trans>,
  lesson: defineCourse(
    [
      'advance-a-pawn',
      'capture-diagonally',
      'develop-a-knight',
      'open-a-diagonal',
      'castle-your-king',
      'activate-a-rook',
      'use-the-queen',
      'escape-check',
      'trap-the-king',
      'avoid-stalemate',
      'promote-a-pawn',
      'fork-two-pieces',
      'capture-en-passant',
      'save-a-draw',
    ],
    async () => (await import('./chess-lesson')).chessLesson
  ),
  loadBoardAssets: loadChessBoard,
  presentation: chessPresentation,
  puzzles: chessPuzzlesClient,
  quickActions: ['puzzles', 'matchmaking'],
  settings: chessSettings,
});
