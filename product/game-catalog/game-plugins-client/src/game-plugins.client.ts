import { battleshipGameClient } from '@product/battleship-client/battleship-game-client';
import { chessGameClient } from '@product/chess-root-client/chess-game-client';
import { connectFourGameClient } from '@product/connect-four-client/connect-four-game-client';
import type { GameClientRegistration } from '@product/game-menu-client/game-client';
import { assertGameClientDefinitions } from '@product/game-menu-client/game-client';
import { assertGameModes } from '@product/game-menu-client/game-frame-contract';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { heartsGameClient } from '@product/hearts-client/hearts-game-client';
import {
  lightCyclesDuelClient,
  lightCyclesQuadClient,
  lightCyclesTrioClient,
} from '@product/light-cycles-client/light-cycles-game-client';
import { numberlinkGameClient } from '@product/numberlink-client/numberlink-game-client';
import { pongGameClient } from '@product/pong-client/pong-game-client';
import {
  quoridorFourGameClient,
  quoridorGameClient,
  quoridorHillGameClient,
} from '@product/quoridor-client/quoridor-game-client';
import { sokobanGameClient } from '@product/sokoban-client/sokoban-game-client';
import {
  assertGameRegistry,
  assertMatchingGameIds,
} from '@product/spaces-shared/load-game-plugins';
import {
  wordTiles3GameClient,
  wordTiles4GameClient,
  wordTilesGameClient,
} from '@product/word-tiles-client/word-tiles-game-client';

export const GAME_CLIENT_DEFINITIONS = [
  chessGameClient,
  connectFourGameClient,
  battleshipGameClient,
  numberlinkGameClient,
  sokobanGameClient,
  quoridorGameClient,
  quoridorFourGameClient,
  quoridorHillGameClient,
  wordTilesGameClient,
  wordTiles3GameClient,
  wordTiles4GameClient,
  heartsGameClient,
  pongGameClient,
  lightCyclesDuelClient,
  lightCyclesTrioClient,
  lightCyclesQuadClient,
] as const satisfies readonly GameClientRegistration[];

assertGameRegistry(GAME_CLIENT_DEFINITIONS);
assertGameClientDefinitions('GAME_CLIENT_DEFINITIONS', GAME_CLIENT_DEFINITIONS);
assertGameModes('GAME_CLIENT_DEFINITIONS', GAME_CLIENT_DEFINITIONS);
assertMatchingGameIds(GAME_DEFINITIONS, GAME_CLIENT_DEFINITIONS);
