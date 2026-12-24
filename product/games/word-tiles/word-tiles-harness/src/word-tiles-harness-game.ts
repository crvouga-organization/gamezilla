import {
  assertHarnessGame,
  type TurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import {
  wordTiles3GameClient,
  wordTiles4GameClient,
  wordTilesGameClient,
} from '@product/word-tiles-client/word-tiles-game-client';
import type { TableCue } from '@platform/turn-game-shared/game-cue';
import {
  WORD_TILES_3_PLAYABLE,
  WORD_TILES_4_PLAYABLE,
  WORD_TILES_PLAYABLE,
} from './word-tiles-playable';
import { readWordTilesRecord } from './word-tiles-record-reading';

const PLAYED_WORD: readonly TableCue[] = ['place', 'word-accepted'];

function wordsThenPasses(
  victory: readonly string[],
  words: number
): readonly (readonly TableCue[])[] {
  return victory.map((_, move) => (move < words ? PLAYED_WORD : []));
}

export const WORD_TILES_HARNESS_GAME: TurnHarnessGame = assertHarnessGame({
  configurationChoices: ['mini', 'super'],
  ...WORD_TILES_PLAYABLE,
  client: wordTilesGameClient,
  readRecord: readWordTilesRecord,
  cueExamples: wordsThenPasses(
    WORD_TILES_PLAYABLE.fixtures.firstSideVictory,
    1
  ),
});

export const WORD_TILES_3_HARNESS_GAME: TurnHarnessGame = assertHarnessGame({
  configurationChoices: ['mini', 'super'],
  ...WORD_TILES_3_PLAYABLE,
  client: wordTiles3GameClient,
  readRecord: readWordTilesRecord,
  cueExamples: wordsThenPasses(
    WORD_TILES_3_PLAYABLE.fixtures.firstSideVictory,
    1
  ),
});

export const WORD_TILES_4_HARNESS_GAME: TurnHarnessGame = assertHarnessGame({
  configurationChoices: ['mini', 'super'],
  ...WORD_TILES_4_PLAYABLE,
  client: wordTiles4GameClient,
  readRecord: readWordTilesRecord,
  cueExamples: wordsThenPasses(
    WORD_TILES_4_PLAYABLE.fixtures.firstSideVictory,
    3
  ),
});
