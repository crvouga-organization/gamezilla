import { chessBoardPuzzleSoundMap } from '@platform/sounds-shared/sound-evidence';
import { chessGameClient } from '@product/chess-root-client/chess-game-client';
import type { TurnHarnessGame } from '@product/game-session-harness/harness-game';
import {
  assertHarnessGame,
  sameCuesEveryMove,
} from '@product/game-session-harness/harness-game';
import { CHESS_HARNESS_SLICE } from './chess-harness-slice';
import { CHESS_PLAYABLE } from './chess-playable';
import { readChessRecord } from './chess-record-reading';
import { LICHESS_FILE_FIXTURES } from './lichess-file-fixtures';

export const CHESS_HARNESS_GAME: TurnHarnessGame = assertHarnessGame({
  ...CHESS_PLAYABLE,
  client: chessGameClient,
  configurationChoices: ['chess960', 'standard'],
  slice: CHESS_HARNESS_SLICE,
  readRecord: readChessRecord,
  puzzleFile: LICHESS_FILE_FIXTURES,
  cueExamples: sameCuesEveryMove(CHESS_PLAYABLE.fixtures.firstSideVictory, [
    'move',
  ]),
  puzzleSounds: chessBoardPuzzleSoundMap(),
});
