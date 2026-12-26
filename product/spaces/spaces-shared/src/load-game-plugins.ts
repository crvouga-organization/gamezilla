import type { Message } from '@platform/message-shared/message';
import type { RoomModule, RoomState } from '@platform/room-shared/types';
import { assertRoomModuleName } from '@platform/room-shared/types';
import type { Random } from '@platform/uuid-shared/create-id';
import type { GameDefinition } from './game';
import { gameModules } from './game-modules';
import {
  createSpaceModule,
  type SpaceModule,
  type SpaceModulePorts,
} from './space-module';
import { SPACE_ROOM_MODULE_NAME } from './space-room-topic';

export function assertGameRegistry(
  defs: readonly { readonly id: string }[]
): void {
  const seen = new Set<string>();
  for (const def of defs) {
    if (seen.has(def.id)) {
      throw new Error(`game registry: duplicate game id ${def.id}`);
    }
    seen.add(def.id);
  }
}

type RegisteredShared = {
  readonly id: string;
  readonly puzzlePacks?: unknown;
  readonly registration?: {
    readonly capabilities: { readonly puzzles?: unknown };
  };
};

type RegisteredClient = {
  readonly id: string;
  readonly puzzleFeed?: unknown;
  readonly puzzlePacks?: unknown;
};

function assertContentAgreement(
  game: RegisteredShared,
  shown: RegisteredClient,
  index: number
): void {
  const offered = game.puzzlePacks !== undefined;
  if (offered && shown.puzzlePacks === undefined)
    throw new Error(
      `game registry: "${game.id}" offers puzzle content but GAME_CLIENT_DEFINITIONS[${index}] has no puzzlePacks part`
    );
  if (!offered && shown.puzzlePacks !== undefined)
    throw new Error(
      `game registry: GAME_CLIENT_DEFINITIONS[${index}] ("${game.id}") renders puzzle content but its shared game offers no puzzle content`
    );
}

function assertEveryGameHasClient(
  shared: readonly RegisteredShared[],
  clientIds: ReadonlySet<string>
): void {
  for (const [index, game] of shared.entries())
    if (!clientIds.has(game.id))
      throw new Error(
        `game registry: "${game.id}" is in GAME_DEFINITIONS but has no client — add its defineGameClient(...) value to GAME_CLIENT_DEFINITIONS at index ${String(index)}`
      );
}

function assertEveryClientHasGame(
  client: readonly RegisteredClient[],
  sharedIds: ReadonlySet<string>
): void {
  for (const game of client)
    if (!sharedIds.has(game.id))
      throw new Error(
        `game registry: client "${game.id}" has no game — register its defineGame(...) value in GAME_DEFINITIONS, or give its defineGameClient the shared definition of the game it shows`
      );
}

function assertPuzzlesAgreement(
  game: RegisteredShared,
  shown: RegisteredClient,
  index: number
): void {
  const offered = game.registration?.capabilities.puzzles !== undefined;
  if (offered && shown.puzzleFeed === undefined)
    throw new Error(
      `game registry: "${game.id}" offers puzzles but GAME_CLIENT_DEFINITIONS[${String(index)}] has no puzzleFeed part — give its defineGameClient a puzzleFeed part (its board), made with this definition as its shared`
    );
  if (!offered && shown.puzzleFeed !== undefined)
    throw new Error(
      `game registry: GAME_CLIENT_DEFINITIONS[${String(index)}] ("${game.id}") has a puzzleFeed part but GAME_DEFINITIONS[${String(index)}] offers no puzzles — register the definition its client was made with`
    );
}

function assertClientAtIndex(
  game: RegisteredShared,
  shown: RegisteredClient,
  index: number
): void {
  if (shown.id !== game.id)
    throw new Error(
      `game registry: GAME_CLIENT_DEFINITIONS[${String(index)}] is "${shown.id}" but GAME_DEFINITIONS[${String(index)}] is "${game.id}" — list the clients in the order of GAME_DEFINITIONS`
    );
  assertContentAgreement(game, shown, index);
  assertPuzzlesAgreement(game, shown, index);
}

export function assertMatchingGameIds(
  shared: readonly RegisteredShared[],
  client: readonly RegisteredClient[]
): void {
  const clientIds = new Set(client.map((c) => c.id));
  const sharedIds = new Set(shared.map((s) => s.id));
  assertEveryGameHasClient(shared, clientIds);
  assertEveryClientHasGame(client, sharedIds);
  for (const [index, game] of shared.entries()) {
    const shown = client[index];
    if (shown !== undefined) assertClientAtIndex(game, shown, index);
  }
}

export function composeSpaceRoomModule(
  games: readonly GameDefinition[],
  ports: SpaceModulePorts
): SpaceModule {
  return createSpaceModule(
    assertRoomModuleName(SPACE_ROOM_MODULE_NAME),
    games,
    ports
  );
}

export function composeRoomModules(
  games: readonly GameDefinition[],
  now: () => number,
  random: Random
): readonly RoomModule<RoomState, Message, Message, string>[] {
  return [
    composeSpaceRoomModule(games, { now, random, authority: true }),
    ...gameModules(games).flatMap((game) => game.matchRooms ?? []),
  ];
}
