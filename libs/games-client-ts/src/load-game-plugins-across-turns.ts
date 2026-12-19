import type { GameClientRegistration } from '@libs/game-menu-client-ts/game-client';
import { assertGameClientDefinitions } from '@libs/game-menu-client-ts/game-client';
import { assertGameModes } from '@libs/game-menu-client-ts/game-frame-contract';
import {
  loadSharedGame,
  sealLoadedGameDefinitions,
} from '@libs/games-shared-ts/loaded-game-plugins';
import {
  assertGameRegistry,
  assertMatchingGameIds,
} from '@libs/spaces-shared-ts/load-game-plugins';

type SealedGames = ReturnType<typeof sealLoadedGameDefinitions>;

export type BundledGamePlugins = {
  readonly definitions: SealedGames['definitions'];
  readonly clients: readonly GameClientRegistration[];
  readonly turnGames: SealedGames['turnGames'];
};

type LoadedDefinition = Awaited<ReturnType<typeof loadSharedGame.chess>>;

type GamePiece = {
  readonly definition: LoadedDefinition;
  readonly clients: readonly GameClientRegistration[];
};

async function loadChess(): Promise<GamePiece> {
  const [definition, client] = await Promise.all([
    loadSharedGame.chess(),
    import('@libs/chess-root-client-ts/chess-game-client'),
  ]);
  return { definition, clients: [client.chessGameClient] };
}

async function loadConnectFour(): Promise<GamePiece> {
  const [definition, client] = await Promise.all([
    loadSharedGame.connectFour(),
    import('@libs/connect-four-client-ts/connect-four-game-client'),
  ]);
  return { definition, clients: [client.connectFourGameClient] };
}

async function loadBattleship(): Promise<GamePiece> {
  const [definition, client] = await Promise.all([
    loadSharedGame.battleship(),
    import('@libs/battleship-client-ts/battleship-game-client'),
  ]);
  return { definition, clients: [client.battleshipGameClient] };
}

async function loadNumberlink(): Promise<GamePiece> {
  const [definition, client] = await Promise.all([
    loadSharedGame.numberlink(),
    import('@libs/numberlink-client-ts/numberlink-game-client'),
  ]);
  return { definition, clients: [client.numberlinkGameClient] };
}

async function loadSokoban(): Promise<GamePiece> {
  const [definition, client] = await Promise.all([
    loadSharedGame.sokoban(),
    import('@libs/sokoban-client-ts/sokoban-game-client'),
  ]);
  return { definition, clients: [client.sokobanGameClient] };
}

async function loadQuoridor(): Promise<readonly GamePiece[]> {
  const [definitions, client] = await Promise.all([
    loadSharedGame.quoridor(),
    import('@libs/quoridor-client-ts/quoridor-game-client'),
  ]);
  return [
    { definition: definitions[0], clients: [client.quoridorGameClient] },
    { definition: definitions[1], clients: [client.quoridorFourGameClient] },
    { definition: definitions[2], clients: [client.quoridorHillGameClient] },
  ];
}

async function loadHearts(): Promise<GamePiece> {
  const [definition, client] = await Promise.all([
    loadSharedGame.hearts(),
    import('@libs/hearts-client-ts/hearts-game-client'),
  ]);
  return { definition, clients: [client.heartsGameClient] };
}

async function loadPong(): Promise<GamePiece> {
  const [definition, client] = await Promise.all([
    loadSharedGame.pong(),
    import('@libs/pong-client-ts/pong-game-client'),
  ]);
  return { definition, clients: [client.pongGameClient] };
}

async function loadWordTiles(): Promise<readonly GamePiece[]> {
  const [definitions, client] = await Promise.all([
    loadSharedGame.wordTiles(),
    import('@libs/word-tiles-client-ts/word-tiles-game-client'),
  ]);
  return [
    { definition: definitions[0], clients: [client.wordTilesGameClient] },
    { definition: definitions[1], clients: [client.wordTiles3GameClient] },
    { definition: definitions[2], clients: [client.wordTiles4GameClient] },
  ];
}

async function loadLightCycles(): Promise<readonly GamePiece[]> {
  const [definitions, client] = await Promise.all([
    loadSharedGame.lightCycles(),
    import('@libs/light-cycles-client-ts/light-cycles-game-client'),
  ]);
  return [
    { definition: definitions[0], clients: [client.lightCyclesDuelClient] },
    { definition: definitions[1], clients: [client.lightCyclesTrioClient] },
    { definition: definitions[2], clients: [client.lightCyclesQuadClient] },
  ];
}

const GAME_PLUGIN_TURNS: readonly (() => Promise<readonly GamePiece[]>)[] = [
  async () => [await loadChess()],
  async () => [await loadConnectFour()],
  async () => [await loadBattleship()],
  async () => [await loadNumberlink()],
  async () => [await loadSokoban()],
  loadQuoridor,
  loadWordTiles,
  async () => [await loadHearts()],
  async () => [await loadPong()],
  loadLightCycles,
];

const pluginLoad: { current: Promise<BundledGamePlugins> | null } = {
  current: null,
};

async function loadUncached(
  yieldTurn: () => Promise<void>
): Promise<BundledGamePlugins> {
  const definitions: LoadedDefinition[] = [];
  const clients: GameClientRegistration[] = [];
  for (const load of GAME_PLUGIN_TURNS) {
    const pieces = await load();
    for (const piece of pieces) {
      definitions.push(piece.definition);
      clients.push(...piece.clients);
    }
    await yieldTurn();
  }
  const sealed = sealLoadedGameDefinitions(definitions);
  assertGameRegistry(clients);
  assertGameClientDefinitions('GAME_CLIENT_DEFINITIONS', clients);
  assertGameModes('GAME_CLIENT_DEFINITIONS', clients);
  assertMatchingGameIds(definitions, clients);
  await yieldTurn();
  return {
    definitions: sealed.definitions,
    clients,
    turnGames: sealed.turnGames,
  };
}

export function loadGamePluginsAcrossTurns(
  yieldTurn: () => Promise<void>
): Promise<BundledGamePlugins> {
  pluginLoad.current ??= loadUncached(yieldTurn).catch((error: unknown) => {
    pluginLoad.current = null;
    throw error;
  });
  return pluginLoad.current;
}
