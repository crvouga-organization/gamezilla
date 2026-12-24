import type { GameClientRegistration } from '@product/game-menu-client/game-client';
import { assertGameClientDefinitions } from '@product/game-menu-client/game-client';
import { assertGameModes } from '@product/game-menu-client/game-frame-contract';
import {
  loadSharedGame,
  sealLoadedGameDefinitions,
} from '@product/game-plugins-shared/loaded-game-plugins';
import {
  assertGameRegistry,
  assertMatchingGameIds,
} from '@product/spaces-shared/load-game-plugins';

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
    import('@product/chess-root-client/chess-game-client'),
  ]);
  return { definition, clients: [client.chessGameClient] };
}

async function loadConnectFour(): Promise<GamePiece> {
  const [definition, client] = await Promise.all([
    loadSharedGame.connectFour(),
    import('@product/connect-four-client/connect-four-game-client'),
  ]);
  return { definition, clients: [client.connectFourGameClient] };
}

async function loadBattleship(): Promise<GamePiece> {
  const [definition, client] = await Promise.all([
    loadSharedGame.battleship(),
    import('@product/battleship-client/battleship-game-client'),
  ]);
  return { definition, clients: [client.battleshipGameClient] };
}

async function loadNumberlink(): Promise<GamePiece> {
  const [definition, client] = await Promise.all([
    loadSharedGame.numberlink(),
    import('@product/numberlink-client/numberlink-game-client'),
  ]);
  return { definition, clients: [client.numberlinkGameClient] };
}

async function loadSokoban(): Promise<GamePiece> {
  const [definition, client] = await Promise.all([
    loadSharedGame.sokoban(),
    import('@product/sokoban-client/sokoban-game-client'),
  ]);
  return { definition, clients: [client.sokobanGameClient] };
}

async function loadQuoridor(): Promise<readonly GamePiece[]> {
  const [definitions, client] = await Promise.all([
    loadSharedGame.quoridor(),
    import('@product/quoridor-client/quoridor-game-client'),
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
    import('@product/hearts-client/hearts-game-client'),
  ]);
  return { definition, clients: [client.heartsGameClient] };
}

async function loadPong(): Promise<GamePiece> {
  const [definition, client] = await Promise.all([
    loadSharedGame.pong(),
    import('@product/pong-client/pong-game-client'),
  ]);
  return { definition, clients: [client.pongGameClient] };
}

async function loadWordTiles(): Promise<readonly GamePiece[]> {
  const [definitions, client] = await Promise.all([
    loadSharedGame.wordTiles(),
    import('@product/word-tiles-client/word-tiles-game-client'),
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
    import('@product/light-cycles-client/light-cycles-game-client'),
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
