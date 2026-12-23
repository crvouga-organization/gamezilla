import type { CommandServerParts } from '@libs/command-server-harness-ts/command-server';
import { consumersFrom } from '@libs/command-server-harness-ts/command-server';
import type {
  RoomRules,
  ServerRoomModule,
  ServerRooms,
} from '@libs/command-server-harness-ts/server-rooms';
import { withRoom } from '@libs/game-matchmaking-client-ts/multiplayer-room-game';
import { multiplayerSettleDue } from '@libs/game-matchmaking-client-ts/multiplayer-settle-due';
import { MULTIPLAYER_MUTATIONS } from '@libs/game-matchmaking-shared-ts/multiplayer-mutations';
import { createGameSessionServer } from '@libs/game-session-server-ts/sub-server';
import { simulationMatchRoom } from '@libs/game-session-shared-ts/simulation-match-definition';
import { withSimulationGameSessions } from '@libs/game-session-shared-ts/simulation-room-definition';
import { authorizeAppMutation } from '@libs/permissions-shared-ts/authorize-app-mutation';
import { APP } from '@libs/runtime-shared-ts/app-subs';
import { createSpaceRoomAuthorizer } from '@libs/spaces-shared-ts/space-room-authorize';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';

type Rooms = ServerRooms['port'];

type RoomRights = NonNullable<
  ReturnType<typeof createGameSessionServer>['roomGrants']
>;

export type MatchServices = CommandServerParts & {
  readonly rights: RoomRights;
};

export type MatchParts = {
  readonly services: (rooms: Rooms, games: TurnGames) => MatchServices;
  readonly roomModule: (games: TurnGames) => ServerRoomModule;
  readonly authorize: (games: TurnGames) => RoomRules;
  readonly client: {
    readonly shown: typeof withRoom;
    readonly settleDue: typeof multiplayerSettleDue;
  };
};

const MUTATIONS = mutationRegistry([...MULTIPLAYER_MUTATIONS]);
const SPACE_ROOM = 'space:';

function onlyMatchRooms(rooms: Rooms): Rooms {
  return {
    ...rooms,
    read: async (topic) =>
      topic.startsWith(SPACE_ROOM) ? {} : rooms.read(topic),
  };
}

function matchServices(all: Rooms, games: TurnGames): MatchServices {
  const rooms = onlyMatchRooms(all);
  const part = createGameSessionServer(rooms, games);
  return {
    mutations: MUTATIONS,
    turnGames: games,
    rooms,
    consumers: consumersFrom((registry) => part.registerOutbox?.(registry)),
    authorizeMutation: async (ctx) => {
      await authorizeAppMutation(ctx);
      await APP.authorizeMutation(ctx);
      await part.authorizeMutation?.(ctx);
    },
    rights: present(part.roomGrants, 'the rights in a match room'),
  };
}

function matchRoomRules(games: TurnGames): RoomRules {
  const definition = withSimulationGameSessions(
    {
      id: 'matched-game',
      commandRouters: [],
      eventRouters: [],
      recoverEffects: () => [],
      matchRooms: [simulationMatchRoom(games)],
    },
    games
  );
  return createSpaceRoomAuthorizer([definition]);
}

export const PRODUCTION_PARTS: MatchParts = {
  services: matchServices,
  roomModule: simulationMatchRoom,
  authorize: matchRoomRules,
  client: { shown: withRoom, settleDue: multiplayerSettleDue },
};
