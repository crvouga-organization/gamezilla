import type { CommandServerParts } from '@product/command-server-harness/command-server';
import { consumersFrom } from '@product/command-server-harness/command-server';
import type {
  RoomRules,
  ServerRoomModule,
  ServerRooms,
} from '@product/command-server-harness/server-rooms';
import { withRoom } from '@product/game-matchmaking-client/multiplayer-room-game';
import { multiplayerSettleDue } from '@product/game-matchmaking-client/multiplayer-settle-due';
import { MULTIPLAYER_MUTATIONS } from '@product/game-matchmaking-shared/multiplayer-mutations';
import { createGameSessionServer } from '@product/game-session-server/sub-server';
import { simulationMatchRoom } from '@product/game-session-shared/simulation-match-definition';
import { withSimulationGameSessions } from '@product/game-session-shared/simulation-room-definition';
import { authorizeAppMutation } from '@product/permissions-shared/authorize-app-mutation';
import { APP } from '@product/app-shell-shared/app-subs';
import { createSpaceRoomAuthorizer } from '@product/spaces-shared/space-room-authorize';
import { present } from '@platform/assert-shared/present';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';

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
