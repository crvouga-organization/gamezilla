import { Trans } from '@platform/lingui-solid-client/macro';
import { chessGameShared } from '@product/chess-game-shared/chess-game';
import {
  chessPuzzleFeedClient,
  importedHistory,
  preloadChessPuzzleBoard,
} from '@product/chess-puzzle-client/chess-puzzle-feed-client';
import { defineGameClient } from '@product/game-menu-client/game-client';
import { chessPresentation, loadChessBoard } from './chess-game-presentation';
import { chessLesson } from './chess-lesson';
import { chessSettings } from './chess-settings';

export const chessGameClient = defineGameClient({
  shared: chessGameShared,
  title: 'Chess',
  caption: 'Puzzles, stats, and game sessions',
  subtitle: () => <Trans>Choose how you want to play.</Trans>,
  lesson: chessLesson,
  loadBoardAssets: () =>
    Promise.all([loadChessBoard(), preloadChessPuzzleBoard()]),
  presentation: chessPresentation,
  puzzleFeed: chessPuzzleFeedClient,
  importedHistory,
  quickActions: ['puzzle-feed', 'matchmaking'],
  settings: chessSettings,
});
