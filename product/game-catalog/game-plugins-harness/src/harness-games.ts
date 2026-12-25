import { BATTLESHIP_HARNESS_GAME } from '@product/battleship-harness/battleship-harness-game';
import { CHESS_HARNESS_GAME } from '@product/chess-root-harness/chess-harness-game';
import { CONNECT_FOUR_HARNESS_GAME } from '@product/connect-four-harness/connect-four-harness-game';
import type { HarnessGame } from '@product/game-session-harness/harness-game';
import { HEARTS_HARNESS_GAME } from '@product/hearts-harness/hearts-harness-game';
import {
  LIGHT_CYCLES_DUEL_HARNESS_GAME,
  LIGHT_CYCLES_QUAD_HARNESS_GAME,
  LIGHT_CYCLES_TRIO_HARNESS_GAME,
} from '@product/light-cycles-harness/light-cycles-harness-game';
import { PONG_HARNESS_GAME } from '@product/pong-harness/pong-harness-game';
import {
  QUORIDOR_FOUR_HARNESS_GAME,
  QUORIDOR_HARNESS_GAME,
  QUORIDOR_HILL_HARNESS_GAME,
} from '@product/quoridor-harness/quoridor-harness-game';
import {
  WORD_TILES_3_HARNESS_GAME,
  WORD_TILES_4_HARNESS_GAME,
  WORD_TILES_HARNESS_GAME,
} from '@product/word-tiles-harness/word-tiles-harness-game';

export const HARNESS_GAMES: readonly HarnessGame[] = [
  CHESS_HARNESS_GAME,
  CONNECT_FOUR_HARNESS_GAME,
  BATTLESHIP_HARNESS_GAME,
  QUORIDOR_HARNESS_GAME,
  QUORIDOR_FOUR_HARNESS_GAME,
  QUORIDOR_HILL_HARNESS_GAME,
  WORD_TILES_HARNESS_GAME,
  WORD_TILES_3_HARNESS_GAME,
  WORD_TILES_4_HARNESS_GAME,
  HEARTS_HARNESS_GAME,
  PONG_HARNESS_GAME,
  LIGHT_CYCLES_DUEL_HARNESS_GAME,
  LIGHT_CYCLES_TRIO_HARNESS_GAME,
  LIGHT_CYCLES_QUAD_HARNESS_GAME,
];
