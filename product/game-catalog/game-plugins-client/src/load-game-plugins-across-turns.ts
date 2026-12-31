import { bringPart } from '@platform/async-shared/deferred';
import type { GameClientRegistration } from '@product/game-menu-client/game-client';
import {
  assertGameClientDefinitions,
  isGameClientRegistration,
} from '@product/game-menu-client/game-client';
import { assertGameModes } from '@product/game-menu-client/game-frame-contract';
import {
  loadSharedGame,
  sealLoadedGameDefinitions,
} from '@product/game-plugins-shared/loaded-game-plugins';
import {
  assertGameRegistry,
  assertMatchingGameIds,
} from '@product/spaces-shared/load-game-plugins';
import { selectedGameModules } from './wall-game-release';

type SealedGames = ReturnType<typeof sealLoadedGameDefinitions>;

export type BundledGamePlugins = {
  readonly unavailable: readonly string[];
  readonly definitions: SealedGames['definitions'];
  readonly clients: readonly GameClientRegistration[];
  readonly turnGames: SealedGames['turnGames'];
};

type LoadedDefinition = Awaited<ReturnType<typeof loadSharedGame.chess>>;

export type FamilyLoader = {
  readonly family: string;
  readonly rules: () => Promise<LoadedDefinition | readonly LoadedDefinition[]>;
  readonly ui: () => Promise<unknown>;
};
const GAME_PLUGIN_TURNS: readonly FamilyLoader[] = [
  {
    family: 'chess',
    rules: loadSharedGame.chess,
    ui: () => import('@product/chess-root-client/chess-game-client'),
  },
  {
    family: 'connect-four',
    rules: loadSharedGame.connectFour,
    ui: () => import('@product/connect-four-client/connect-four-game-client'),
  },
  {
    family: 'battleship',
    rules: loadSharedGame.battleship,
    ui: () => import('@product/battleship-client/battleship-game-client'),
  },
  {
    family: 'numberlink',
    rules: loadSharedGame.numberlink,
    ui: () => import('@product/numberlink-client/numberlink-game-client'),
  },
  {
    family: 'sokoban',
    rules: loadSharedGame.sokoban,
    ui: () => import('@product/sokoban-client/sokoban-game-client'),
  },
  {
    family: 'quoridor',
    rules: loadSharedGame.quoridor,
    ui: () => import('@product/quoridor-client/quoridor-game-client'),
  },
  {
    family: 'word-tiles',
    rules: loadSharedGame.wordTiles,
    ui: () => import('@product/word-tiles-client/word-tiles-game-client'),
  },
  {
    family: 'hearts',
    rules: loadSharedGame.hearts,
    ui: () => import('@product/hearts-client/hearts-game-client'),
  },
  {
    family: 'pong',
    rules: loadSharedGame.pong,
    ui: () => import('@product/pong-client/pong-game-client'),
  },
  {
    family: 'light-cycles',
    rules: loadSharedGame.lightCycles,
    ui: () => import('@product/light-cycles-client/light-cycles-game-client'),
  },
];

function checkedClients(
  module: unknown,
  definitions: readonly LoadedDefinition[]
) {
  if (!module || typeof module !== 'object')
    throw new Error('Invalid game client module');
  const entries = Object.values(module).filter(isGameClientRegistration);
  const clients = definitions.map((game) => {
    const client = entries.find((entry) => entry.id === game.id);
    if (!client) throw new Error('Missing game client');
    return client;
  });
  assertGameRegistry(clients);
  assertGameClientDefinitions('GAME_CLIENT_DEFINITIONS', clients);
  assertGameModes('GAME_CLIENT_DEFINITIONS', clients);
  assertMatchingGameIds(definitions, clients);
  return clients;
}

async function loadClients(
  loader: FamilyLoader,
  definitions: readonly LoadedDefinition[],
  selected: (() => Promise<unknown>) | undefined
) {
  if (selected) {
    try {
      return checkedClients(await selected(), definitions);
    } catch {}
  }
  return checkedClients(await bringPart(loader.ui), definitions);
}

function groupOf(
  group: LoadedDefinition | readonly LoadedDefinition[]
): readonly LoadedDefinition[] {
  return 'id' in group ? [group] : group;
}

export async function loadGamePluginsAcrossTurns(
  yieldTurn: () => Promise<void>,
  loaders: readonly FamilyLoader[] = GAME_PLUGIN_TURNS,
  choices = selectedGameModules(import.meta.url)
): Promise<BundledGamePlugins> {
  const definitions: LoadedDefinition[] = [];
  const clients: GameClientRegistration[] = [];
  const selected = await choices;
  const unavailable: string[] = [];
  for (const loader of loaders) {
    try {
      const group = groupOf(await loader.rules());
      sealLoadedGameDefinitions([...definitions, ...group]);
      definitions.push(...group);
      clients.push(
        ...(await loadClients(loader, group, selected.get(loader.family)))
      );
    } catch {
      unavailable.push(loader.family);
    }
    await yieldTurn();
  }
  if (!clients.length && loaders.length)
    throw new Error('Game modules are unavailable');
  const sealed = sealLoadedGameDefinitions(definitions);
  await yieldTurn();
  return {
    definitions: sealed.definitions,
    clients,
    turnGames: sealed.turnGames,
    unavailable,
  };
}
