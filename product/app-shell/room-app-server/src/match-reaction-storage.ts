import { roomDoKeyNs } from '@platform/room-adapter-durable-object-shared/storage-keys';
import type { DurableObjectKvStorage } from '@platform/room-adapter-durable-object-shared/types';
import type { LiveRoomPorts } from '@platform/room-shared/runtime';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomModule,
  RoomState,
} from '@platform/room-shared/types';
import type {
  ReactionBudget,
  ReactionStore,
} from '@product/game-matchmaking-shared/match-reactions';
import { MATCH_ROOM_MODULE } from '@product/game-matchmaking-shared/match-room';

type Module = RoomModule<RoomState, RoomCommandPayload, RoomEvent, string>;

export function withReactionStorage(
  module: Module,
  storage: Pick<DurableObjectKvStorage, 'get' | 'put'>
): Module {
  const live = module.live;
  if (module.name !== MATCH_ROOM_MODULE || !live) return module;
  const prefix = roomDoKeyNs(module.name).everything + 'reaction-limit.';
  const reactionStore: ReactionStore = {
    read: (player) => storage.get<ReactionBudget>(prefix + player),
    save: (player, budget) => storage.put(prefix + player, budget),
  };
  return {
    ...module,
    live: {
      start(ports: LiveRoomPorts) {
        const scoped = { ...ports, reactionStore };
        return live.start(scoped);
      },
    },
  };
}
