import type { Observation } from '@pkgs/deterministic-scenario-shared-ts/features';
import type { FaultSpec } from '@pkgs/deterministic-scenario-shared-ts/target';
import type { RoomHarness } from '@pkgs/room-root-harness-ts/harness';
import {
  clientIds,
  connected,
  crashedIds,
  downClients,
  heldClients,
  partitioned,
  serverCrashed,
} from '@pkgs/room-root-harness-ts/observations';

export const NEARBY = {
  latencyMeanMs: 20,
  latencyJitterMs: 5,
  dropProbability: 0,
  duplicateProbability: 0,
  reorderWindowMs: 0,
  partitionProbability: 0,
  healProbability: 0,
};

export const FAR_AWAY = {
  ...NEARBY,
  latencyMeanMs: 120,
  latencyJitterMs: 80,
};

export const CONNECTION_FAULTS: Readonly<Record<string, FaultSpec>> = {
  pauseNetwork: {
    fault: 'delayed-acknowledgement',
    boundary: 'device socket',
    level: 'ordinary',
    contract: 'A socket can stay open while its packets stop arriving.',
  },
  disconnect: {
    fault: 'disconnect',
    boundary: 'device socket',
    level: 'ordinary',
    contract: 'A socket can close at any time.',
  },
  down: {
    fault: 'disconnect',
    boundary: 'device link',
    level: 'ordinary',
    contract:
      'A device can lose its network; its socket falls silent until a heartbeat misses.',
  },
  asymmetricLink: {
    fault: 'delayed-acknowledgement',
    boundary: 'device link, from the room',
    level: 'ordinary',
    contract: 'A socket can stall in one direction before the other notices.',
  },
  setFaults: {
    fault: 'latency',
    boundary: 'device link',
    level: 'harsh',
    contract:
      'Packets can be late, repeated or lost; a socket hides that until a lost packet silences it.',
  },
  partition: {
    fault: 'partition',
    boundary: 'device to room',
    level: 'harsh',
    contract:
      'A device and the room can stop reaching each other while the socket looks open.',
  },
  serverCrash: {
    fault: 'process-restart',
    boundary: 'room process',
    level: 'harsh',
    contract:
      'A room can be told to stop, and starts again from storage when it is needed.',
  },
  serverKill: {
    fault: 'process-restart',
    boundary: 'room process, between two storage writes',
    level: 'extreme',
    contract:
      'A room can be evicted without warning, and starts again from storage.',
  },
};

export function observeConnections(room: RoomHarness): Observation {
  const devices = clientIds(room);
  return {
    connected: connected(room).length,
    crashed: crashedIds(room).length,
    stalled: heldClients(room).length,
    offline: downClients(room).length,
    silent: devices.filter((id) => room.kit.net(id).silent()).length,
    impaired: devices.filter((id) => room.kit.net(id).impaired()).length,
    cutOff: partitioned(room).length,
    serverDown: serverCrashed(room),
  };
}
