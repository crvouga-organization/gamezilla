import {
  type AnyGameRegistration,
  assertGameDefinitions,
  type GameRegistration,
  isGameRegistration,
} from '@libs/game-session-shared-ts/game-definition';
import type { GameDefinition } from '@libs/spaces-shared-ts/game';
import { assertGameRegistry } from '@libs/spaces-shared-ts/load-game-plugins';
import {
  createTurnGames,
  type TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { assertGameCostContracts } from './game-cost-contract';
import { assertGameNamespaceOwner } from './game-namespace-owner';

function definitionOf(game: AnyGameRegistration): GameDefinition {
  if (isGameRegistration(game)) return game;
  return game;
}

async function loadChess(): Promise<AnyGameRegistration> {
  const shared = await import('@libs/chess-game-shared-ts/chess-game');
  return shared.chessGameShared;
}

async function loadConnectFour(): Promise<AnyGameRegistration> {
  const shared = await import('@libs/connect-four-shared-ts/connect-four-game');
  return shared.connectFourGameShared;
}

async function loadBattleship(): Promise<AnyGameRegistration> {
  const shared = await import('@libs/battleship-shared-ts/battleship-game');
  return shared.battleshipGameShared;
}

async function loadNumberlink(): Promise<AnyGameRegistration> {
  const shared = await import('@libs/numberlink-shared-ts/numberlink-game');
  return shared.numberlinkGameShared;
}

async function loadSokoban(): Promise<AnyGameRegistration> {
  const shared = await import('@libs/sokoban-shared-ts/sokoban-game');
  return shared.sokobanGameShared;
}

async function loadHearts(): Promise<AnyGameRegistration> {
  const shared = await import('@libs/hearts-shared-ts/hearts-game');
  return shared.heartsGameShared;
}

async function loadPong(): Promise<AnyGameRegistration> {
  const shared = await import('@libs/pong-shared-ts/pong-game');
  return shared.pongGameShared;
}

async function loadQuoridor(): Promise<
  readonly [AnyGameRegistration, AnyGameRegistration, AnyGameRegistration]
> {
  const shared = await import('@libs/quoridor-shared-ts/quoridor-game');
  return [
    shared.quoridorGameShared,
    shared.quoridorFourGameShared,
    shared.quoridorHillGameShared,
  ];
}

async function loadWordTiles(): Promise<
  readonly [AnyGameRegistration, AnyGameRegistration, AnyGameRegistration]
> {
  const shared = await import('@libs/word-tiles-shared-ts/word-tiles-game');
  return [
    shared.wordTilesGameShared,
    shared.wordTiles3GameShared,
    shared.wordTiles4GameShared,
  ];
}

async function loadLightCycles(): Promise<
  readonly [AnyGameRegistration, AnyGameRegistration, AnyGameRegistration]
> {
  const shared = await import('@libs/light-cycles-shared-ts/light-cycles-game');
  return [
    shared.lightCyclesDuelShared,
    shared.lightCyclesTrioShared,
    shared.lightCyclesQuadShared,
  ];
}

export const loadSharedGame = {
  chess: loadChess,
  connectFour: loadConnectFour,
  battleship: loadBattleship,
  numberlink: loadNumberlink,
  sokoban: loadSokoban,
  quoridor: loadQuoridor,
  wordTiles: loadWordTiles,
  hearts: loadHearts,
  pong: loadPong,
  lightCycles: loadLightCycles,
};

export function sealLoadedGameDefinitions(
  definitions: readonly AnyGameRegistration[]
): {
  readonly definitions: readonly GameDefinition[];
  readonly playable: readonly GameRegistration[];
  readonly turnGames: TurnGames;
} {
  assertGameRegistry(definitions);
  assertGameDefinitions('GAME_DEFINITIONS', definitions);
  assertGameCostContracts(definitions);
  const playable = definitions.flatMap((game) =>
    isGameRegistration(game) ? [game] : []
  );
  const owner = playable.find(
    (game) => game.registration.unprefixedNamespace === true
  );
  if (owner !== undefined) assertGameNamespaceOwner(playable, owner);
  return {
    definitions: definitions.map(definitionOf),
    playable,
    turnGames: createTurnGames(playable.map((game) => game.registration)),
  };
}
