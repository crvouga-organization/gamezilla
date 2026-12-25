import type { LocalSimulationSession } from '@product/game-session-shared/simulation-local-session';
import {
  RequestSimulationSnapshot,
  SimulationStateChanged,
} from '@product/game-simulation-shared/simulation-messages';
import type { SpaceOpenRoomEntry } from '@product/spaces-client/space-open-rooms-store';

export function forwardLocalSimulation(
  local: LocalSimulationSession,
  room: {
    readonly live: Pick<SpaceOpenRoomEntry['room']['live'], 'watch' | 'send'>;
  }
): () => void {
  const snapshots = local.subscribe((message) => {
    if (SimulationStateChanged.is(message)) {
      room.live.send(message);
    }
  });
  const requests = room.live.watch((message) => {
    if (RequestSimulationSnapshot.is(message) && local.isReady())
      local.send(message);
  });
  return () => {
    snapshots();
    requests();
  };
}
