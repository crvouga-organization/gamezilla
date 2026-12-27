import type { Observation } from '@platform/deterministic-scenario-shared/features';
import {
  directFaults,
  type SystemDefinition,
} from '@platform/deterministic-scenario-shared/system-definition';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import type { RoomHarness } from '@platform/room-harness/harness';
import {
  clientIds,
  connected,
  crashedIds,
  downClients,
  heldClients,
  linkUpClients,
  partitioned,
  serverCrashed,
} from '@platform/room-harness/observations';
import type { FaultSite } from '@platform/test-runtime-shared/fault-sites';
import {
  canonicalJsonStringify,
  type JsonValue,
} from '@platform/test-runtime-shared/json';
import { NET_FAULT_PROFILES } from './faults';
import { roomNetKey, toKernelFaults } from './network';
import { openLinks, reachingTheServer, runningClients } from './room-actions';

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

const PROFILES = NET_FAULT_PROFILES.map((faults) => ({
  faults,
  key: canonicalJsonStringify(toKernelFaults(faults)),
}));

function linkProfiles(room: RoomHarness) {
  const links = linkUpClients(room).map((clientId) => ({
    clientId,
    key: canonicalJsonStringify(
      room.session.network.faults(roomNetKey(clientId, 'toServer'))
    ),
  }));
  return {
    choices: links.flatMap(({ clientId, key }) =>
      PROFILES.filter((profile) => profile.key !== key).map(({ faults }) => [
        { clientId, faults },
      ])
    ),
    evidence: JSON.stringify(links),
  };
}

function byClient(ids: readonly string[]) {
  return { choices: ids.map((id) => [id]), evidence: JSON.stringify(ids) };
}

export const watchConnectionFaults = directFaults((room: RoomHarness) => {
  const open = byClient(openLinks(room));
  const running = !serverCrashed(room);
  return {
    pauseNetwork: open,
    asymmetricLink: open,
    down: byClient(linkUpClients(room)),
    disconnect: byClient(connected(room)),
    partition: byClient(reachingTheServer(room)),
    setFaults: linkProfiles(room),
    serverCrash: { choices: running, evidence: running },
    serverKill: { choices: running, evidence: running },
  };
});

export const DEVICE_INJECTIONS = {
  armCrashAt: () => [],
  crash: (room: RoomHarness) => runningClients(room).map((id) => [id]),
  clearLocalData: (room: RoomHarness) => clientIds(room).map((id) => [id]),
};

type InjectionChoices<S> = Readonly<
  Record<string, (room: S) => readonly (readonly JsonValue[])[]>
>;

export function watchRoomInjections<S extends Pick<RoomHarness, 'kit'>>(
  choices: InjectionChoices<S>,
  { seededNetwork = [] }: { readonly seededNetwork?: readonly string[] } = {}
): NonNullable<SystemDefinition<S>['watchFaults']> {
  const actions = Object.entries(choices);
  const names = Object.keys(choices);
  return (room, step, initial) => {
    const offers = actions.map(([name, list]) => {
      const options = seededNetwork.includes(name)
        ? { seededNetwork: true as const }
        : {};
      const at = (placement: 'initial' | 'after'): FaultSite[] =>
        list(room).map((args) => ({ args, placement, ...options }));
      const before = initial ? at('initial') : [];
      return { name, sites: () => [...before, ...at('after')] };
    });
    const finish = room.kit.watchFaults(...names, step.action);
    return () => {
      const visits = finish();
      const sites: Record<string, readonly FaultSite[]> = {};
      for (const offer of offers)
        sites[offer.name] = [...offer.sites(), ...(visits[offer.name] ?? [])];
      const scripted = visits[step.action];
      if (scripted?.length && !Object.hasOwn(choices, step.action))
        sites[step.action] = scripted;
      return sites;
    };
  };
}

export function sendingClients(room: RoomHarness): readonly string[] {
  const reachable = new Set(reachingTheServer(room));
  return connected(room).filter(
    (id) =>
      reachable.has(id) &&
      !room.session.network.isHeld(roomNetKey(id, 'toServer'))
  );
}

export function injectFrame(
  { session, kit }: RoomHarness,
  action: string,
  frame: JsonValue,
  send: () => void
): void {
  const pending = session.network.inFlight();
  send();
  if (session.network.inFlight() > pending) kit.faultFired(action, [frame]);
}
