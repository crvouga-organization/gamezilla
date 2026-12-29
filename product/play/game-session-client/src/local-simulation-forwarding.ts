import type { LocalSimulationSession } from '@product/game-session-shared/simulation-local-session';
import {
  RequestSimulationSnapshot,
  SimulationStateChanged,
} from '@product/game-simulation-shared/simulation-messages';
import type { SpaceOpenRoomEntry } from '@product/spaces-client/space-open-rooms-store';

type SharedRoom = Pick<SpaceOpenRoomEntry['room'], 'roster'> & {
  readonly live: Pick<SpaceOpenRoomEntry['room']['live'], 'watch' | 'send'>;
};

export function forwardLocalSimulation(
  local: Pick<LocalSimulationSession, 'subscribe' | 'isReady' | 'send'>,
  room: SharedRoom
): () => void {
  let isAwaited = false;
  const snapshots = local.subscribe((message) => {
    if (!SimulationStateChanged.is(message)) return;
    if (!isAwaited && room.roster.read().length <= 1) return;
    isAwaited = false;
    room.live.send(message);
  });
  const requests = room.live.watch((message) => {
    if (!RequestSimulationSnapshot.is(message) || !local.isReady()) return;
    isAwaited = true;
    local.send(message);
  });
  return () => {
    snapshots();
    requests();
  };
}
