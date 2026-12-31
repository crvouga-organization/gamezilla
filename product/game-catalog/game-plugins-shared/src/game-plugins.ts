import { battleshipGameShared } from '@product/battleship-shared/battleship-game';
import { chessGameShared } from '@product/chess-game-shared/chess-game';
import { connectFourGameShared } from '@product/connect-four-shared/connect-four-game';
import {
  type AnyGameRegistration,
  assertGameDefinitions,
  type GameRegistration,
  isGameRegistration,
} from '@product/game-session-shared/game-definition';
import { heartsGameShared } from '@product/hearts-shared/hearts-game';
import {
  lightCyclesDuelShared,
  lightCyclesQuadShared,
  lightCyclesTrioShared,
} from '@product/light-cycles-shared/light-cycles-game';
import { numberlinkGameShared } from '@product/numberlink-shared/numberlink-game';
import { pongGameShared } from '@product/pong-shared/pong-game';
import {
  quoridorFourGameShared,
  quoridorGameShared,
  quoridorHillGameShared,
} from '@product/quoridor-shared/quoridor-game';
import { sokobanGameShared } from '@product/sokoban-shared/sokoban-game';
import { assertGameRegistry } from '@product/spaces-shared/load-game-plugins';
import {
  wordTiles3GameShared,
  wordTiles4GameShared,
  wordTilesGameShared,
} from '@product/word-tiles-shared/word-tiles-game';
import {
  assertCompleteCostExceptions,
  assertGameCostContracts,
} from './game-cost-contract';
import { assertGameNamespaceOwner } from './game-namespace-owner';

export { loadChessHistoryCodec } from '@product/chess-game-shared/chess-game';

export const GAME_DEFINITIONS = [
  chessGameShared,
  connectFourGameShared,
  battleshipGameShared,
  numberlinkGameShared,
  sokobanGameShared,
  quoridorGameShared,
  quoridorFourGameShared,
  quoridorHillGameShared,
  wordTilesGameShared,
  wordTiles3GameShared,
  wordTiles4GameShared,
  heartsGameShared,
  pongGameShared,
  lightCyclesDuelShared,
  lightCyclesTrioShared,
  lightCyclesQuadShared,
] as const satisfies readonly AnyGameRegistration[];

export const PLAYABLE_GAME_DEFINITIONS: readonly GameRegistration[] =
  GAME_DEFINITIONS.flatMap((game) => (isGameRegistration(game) ? [game] : []));

assertGameRegistry(GAME_DEFINITIONS);
assertGameDefinitions('GAME_DEFINITIONS', GAME_DEFINITIONS);
assertGameNamespaceOwner(PLAYABLE_GAME_DEFINITIONS, chessGameShared);
assertGameCostContracts(GAME_DEFINITIONS);
assertCompleteCostExceptions(GAME_DEFINITIONS);
