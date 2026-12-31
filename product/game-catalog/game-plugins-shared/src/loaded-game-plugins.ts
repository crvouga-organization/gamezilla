import { bringPart } from '@platform/async-shared/deferred';
import {
  createTurnGames,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import {
  type AnyGameRegistration,
  assertGameDefinitions,
  type GameRegistration,
  isGameRegistration,
} from '@product/game-session-shared/game-definition';
import type { GameDefinition } from '@product/spaces-shared/game';
import { assertGameRegistry } from '@product/spaces-shared/load-game-plugins';
import { assertGameCostContracts } from './game-cost-contract';
import { assertGameNamespaceOwner } from './game-namespace-owner';

function definitionOf(game: AnyGameRegistration): GameDefinition {
  if (isGameRegistration(game)) return game;
  return game;
}

async function loadChess(): Promise<AnyGameRegistration> {
  const shared = await bringPart(
    () => import('@product/chess-game-shared/chess-game')
  );
  return shared.chessGameShared;
}

async function loadConnectFour(): Promise<AnyGameRegistration> {
  const shared = await bringPart(
    () => import('@product/connect-four-shared/connect-four-game')
  );
  return shared.connectFourGameShared;
}

async function loadBattleship(): Promise<AnyGameRegistration> {
  const shared = await bringPart(
    () => import('@product/battleship-shared/battleship-game')
  );
  return shared.battleshipGameShared;
}

async function loadNumberlink(): Promise<AnyGameRegistration> {
  const shared = await bringPart(
    () => import('@product/numberlink-shared/numberlink-game')
  );
  return shared.numberlinkGameShared;
}

async function loadSokoban(): Promise<AnyGameRegistration> {
  const shared = await bringPart(
    () => import('@product/sokoban-shared/sokoban-game')
  );
  return shared.sokobanGameShared;
}

async function loadHearts(): Promise<AnyGameRegistration> {
  const shared = await bringPart(
    () => import('@product/hearts-shared/hearts-game')
  );
  return shared.heartsGameShared;
}

async function loadPong(): Promise<AnyGameRegistration> {
  const shared = await bringPart(
    () => import('@product/pong-shared/pong-game')
  );
  return shared.pongGameShared;
}

async function loadQuoridor(): Promise<
  readonly [AnyGameRegistration, AnyGameRegistration, AnyGameRegistration]
> {
  const shared = await bringPart(
    () => import('@product/quoridor-shared/quoridor-game')
  );
  return [
    shared.quoridorGameShared,
    shared.quoridorFourGameShared,
    shared.quoridorHillGameShared,
  ];
}

async function loadWordTiles(): Promise<
  readonly [AnyGameRegistration, AnyGameRegistration, AnyGameRegistration]
> {
  const shared = await bringPart(
    () => import('@product/word-tiles-shared/word-tiles-game')
  );
  return [
    shared.wordTilesGameShared,
    shared.wordTiles3GameShared,
    shared.wordTiles4GameShared,
  ];
}

async function loadLightCycles(): Promise<
  readonly [AnyGameRegistration, AnyGameRegistration, AnyGameRegistration]
> {
  const shared = await bringPart(
    () => import('@product/light-cycles-shared/light-cycles-game')
  );
  return [
    shared.lightCyclesDuelShared,
    shared.lightCyclesTrioShared,
    shared.lightCyclesQuadShared,
  ];
}

export function bringGame<Rules, Client>(
  rules: () => Promise<Rules>,
  client: () => Promise<Client>
): Promise<[Rules, Client]> {
  return Promise.all([rules(), bringPart(client)]);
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
