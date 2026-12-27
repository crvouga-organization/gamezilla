import type { RoomCommandPayload } from '@platform/room-shared/types';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import type { DomainOp } from './actions';
import type { RoomCrashEvent } from './edge-faults';
import { ALL_ROOM_CRASH_EVENTS } from './edge-faults';
import { NET_FAULT_PROFILES } from './faults';
import type { RoomHarness } from './harness';
import type { MalformedMessageInjectKind } from './malformed-messages';
import {
  buildMalformedMessageRaw,
  MALFORMED_MESSAGE_INJECT_KINDS,
} from './malformed-messages';
import type { RoomFaultProfile, RoomNetSetArg } from './network';
import {
  ROOM_SERVER_ENDPOINT,
  roomClientEndpoint,
  roomNetKey,
} from './network';
import {
  caps,
  clientIds,
  clock,
  connected,
  crashedIds,
  downClients,
  heldClients,
  linkUpClients,
  partitioned,
  releasableClients,
  serverCrashed,
} from './observations';
import { prepareClientsForInSync } from './play';

type AddClientSpec = {
  readonly id: string;
  readonly identity?: string;
  readonly clientId?: string;
};

type ArmCrashAtSpec = {
  readonly clientId: string;
  readonly event: RoomCrashEvent;
};

type SetFaultsSpec = {
  readonly clientId: string;
  readonly faults: RoomFaultProfile;
};

type MalformedMessageSpec = {
  readonly clientId: string;
  readonly kind: MalformedMessageInjectKind;
};

function arbClientId(ids: readonly string[]) {
  return fc.constantFrom(...ids);
}

function pickClientId(ids: readonly string[]) {
  return gen(arbClientId(ids));
}

export const addClient = defineAction<RoomHarness, [AddClientSpec]>({
  name: 'addClient',
  pool: false,
  act: async (s, spec) => {
    if (s.kit.clients.has(spec.id)) return;
    await s.kit.addClient(spec);
  },
});

type Dispatch =
  | DomainOp
  | {
      readonly clientId: string;
      readonly payload: RoomCommandPayload;
    };

export const dispatch = defineAction<RoomHarness, [Dispatch]>({
  name: 'domain',
  enabled: (s) => clientIds(s).length > 0,
  weight: (s) => {
    const ids = connected(s);
    return ids.length > 0 && s.app.domainOpArbs({ clientIds: ids }).length > 0
      ? 3
      : 0;
  },
  sample: (s) =>
    gen(
      fc
        .oneof(...s.app.domainOpArbs({ clientIds: connected(s) }))
        .map((op) => ({
          clientId: op.clientId,
          payload: s.app.toPayload(op),
        }))
    ),
  act: (s, op) => {
    const c = s.kit.clients.get(op.clientId);
    if (c !== undefined)
      c.dispatch('payload' in op ? op.payload : s.app.toPayload(op));
  },
});

type ClientsOf = (room: RoomHarness) => readonly string[];

export const openLinks: ClientsOf = (room) =>
  linkUpClients(room).filter(
    (id) =>
      !room.session.network.isHeld(roomNetKey(id, 'toClient')) &&
      !room.session.network.isHeld(roomNetKey(id, 'toServer'))
  );

export const reachingTheServer: ClientsOf = (room) =>
  clientIds(room).filter(
    (id) =>
      !room.session.network.isPartitioned(
        ROOM_SERVER_ENDPOINT,
        roomClientEndpoint(id)
      )
  );

const withoutSocket: ClientsOf = (room) => {
  const gone = new Set([...connected(room), ...crashedIds(room)]);
  return clientIds(room).filter((id) => !gone.has(id));
};

const crashedFirst: ClientsOf = (room) => {
  const crashed = crashedIds(room);
  return crashed.length > 0 ? crashed : clientIds(room);
};

function troubled(room: RoomHarness): boolean {
  return (
    serverCrashed(room) ||
    crashedIds(room).length > 0 ||
    downClients(room).length > 0 ||
    partitioned(room).length > 0 ||
    clientIds(room).some((id) => room.kit.net(id).impaired())
  );
}

export const serverKill = defineAction<RoomHarness>({
  name: 'serverKill',
  enabled: (room) => !serverCrashed(room),
  act: (room) => room.kit.serverKill(),
});

export const pauseNetwork = defineAction<RoomHarness, [string]>({
  name: 'pauseNetwork',
  enabled: (s) => openLinks(s).length > 0,
  sample: (s) => pickClientId(openLinks(s)),
  act: (s, id) => {
    s.kit.net(id).set('hold');
  },
});

export const resumeNetwork = defineAction<RoomHarness, [string]>({
  name: 'resumeNetwork',
  enabled: (s) => clientIds(s).length > 0,
  weight: (s) => (releasableClients(s).length > 0 ? 1 : 0),
  sample: (s) => pickClientId(releasableClients(s)),
  act: (s, id) => {
    s.kit.net(id).set('ok');
  },
});

const down = defineAction<RoomHarness, [string]>({
  name: 'down',
  enabled: (s) => linkUpClients(s).length > 0,
  sample: (s) => pickClientId(linkUpClients(s)),
  act: (s, id) => {
    s.kit.net(id).set('down');
  },
});

export const disconnect = defineAction<RoomHarness, [string]>({
  name: 'disconnect',
  enabled: (s) => connected(s).length > 0,
  sample: (s) => pickClientId(connected(s)),
  act: async (s, id) => {
    await s.kit.clients.get(id)?.disconnect();
  },
});

export const connect = defineAction<RoomHarness, [string]>({
  name: 'connect',
  enabled: (s) => withoutSocket(s).length > 0,
  sample: (s) => pickClientId(withoutSocket(s)),
  act: async (s, id) => {
    await s.kit.clients.get(id)?.connect();
  },
});

const takeOver = defineAction<RoomHarness, [string]>({
  name: 'takeOver',
  enabled: (s) => clientIds(s).length > 0,
  sample: (s) => pickClientId(clientIds(s)),
  act: async (s, id) => {
    await s.kit.node(id).takeOver();
  },
});

export const runningClients: ClientsOf = (room) =>
  clientIds(room).filter((id) => !room.clients.get(id)?.isCrashed());

export const crash = defineAction<RoomHarness, [string]>({
  name: 'crash',
  enabled: (s) => runningClients(s).length > 0,
  sample: (s) => pickClientId(runningClients(s)),
  act: async (s, id) => {
    const client = s.clients.get(id);
    const running = client?.isCrashed() === false;
    await s.kit.node(id).crash();
    if (running && client.isCrashed()) s.kit.faultFired('crash', [id]);
  },
});

export const restart = defineAction<RoomHarness, [string]>({
  name: 'restart',
  enabled: (s) => crashedFirst(s).length > 0,
  sample: (s) => pickClientId(crashedFirst(s)),
  act: async (s, id) => {
    const c = s.kit.clients.get(id);
    if (c !== undefined && !c.isCrashed()) await s.kit.node(id).crash();
    await s.kit.node(id).restart();
  },
});

const clearLocalData = defineAction<RoomHarness, [string]>({
  name: 'clearLocalData',
  enabled: (s) => clientIds(s).length > 0,
  sample: (s) => pickClientId(clientIds(s)),
  act: async (s, id) => {
    await s.kit.node(id).clearLocalData();
  },
});

const setFaults = defineAction<RoomHarness, [SetFaultsSpec]>({
  name: 'setFaults',
  enabled: (s) => clientIds(s).length > 0,
  weight: (s) => (linkUpClients(s).length > 0 ? 1 : 0),
  sample: (s) =>
    gen(
      fc.record({
        clientId: arbClientId(linkUpClients(s)),
        faults: fc.constantFrom(...NET_FAULT_PROFILES),
      })
    ),
  act: (s, spec) => {
    s.kit.net(spec.clientId).set(spec.faults);
  },
});

const asymmetricLink = defineAction<RoomHarness, [string]>({
  name: 'asymmetricLink',
  enabled: (s) => openLinks(s).length > 0,
  sample: (s) => pickClientId(openLinks(s)),
  act: (s, id) => {
    s.kit.net(id).set({ toClient: 'hold', toServer: 'ok' });
  },
});

export const serverCrash = defineAction<RoomHarness>({
  name: 'serverCrash',
  enabled: (s) => !serverCrashed(s),
  act: async (s) => {
    await s.kit.serverCrash();
  },
});

export const serverRestart = defineAction<RoomHarness>({
  name: 'serverRestart',
  enabled: (s) => serverCrashed(s),
  act: async (s) => {
    await s.kit.serverRestart();
  },
});

const partition = defineAction<RoomHarness, [string]>({
  name: 'partition',
  enabled: (s) => reachingTheServer(s).length > 0,
  sample: (s) => pickClientId(reachingTheServer(s)),
  act: (s, id) => {
    s.session.network.partition(ROOM_SERVER_ENDPOINT, roomClientEndpoint(id));
  },
});

async function recoverClients({ kit }: RoomHarness): Promise<void> {
  await prepareClientsForInSync(kit);
  await kit.recoverAll();
}

const restoreNetwork = defineAction<RoomHarness>({
  name: 'restoreNetwork',
  enabled: troubled,
  weight: (s) =>
    Math.max(
      1,
      partitioned(s).length + heldClients(s).length + downClients(s).length
    ),
  act: async (s) => {
    if (caps(s).includes('partition')) s.session.network.healAll();
    await recoverClients(s);
  },
});

export const recoverAll = defineAction<RoomHarness>({
  name: 'recoverAll',
  pool: false,
  act: recoverClients,
});

const clearFaults = defineAction<RoomHarness>({
  name: 'clearFaults',
  pool: false,
  act: (s) => {
    s.kit.clearEdgeFaults();
  },
});

const armCrashAt = defineAction<RoomHarness, [ArmCrashAtSpec]>({
  name: 'armCrashAt',
  weight: (s) => (connected(s).length > 0 ? 1 : 0),
  sample: (s) =>
    gen(
      fc.record({
        clientId: arbClientId(connected(s)),
        event: fc.constantFrom(...ALL_ROOM_CRASH_EVENTS),
      })
    ),
  act: (s, spec) => {
    s.kit.armCrashAt(spec.clientId, spec.event);
  },
});

const malformedMessages = defineAction<RoomHarness, [MalformedMessageSpec]>({
  name: 'malformedMessages',
  enabled: (s) => connected(s).length > 0,
  weight: 1,
  sample: (s) =>
    gen(
      fc.record({
        clientId: arbClientId(connected(s)),
        kind: fc.constantFrom(...MALFORMED_MESSAGE_INJECT_KINDS),
      })
    ),
  act: (s, spec) => {
    const c = s.kit.clients.get(spec.clientId);
    if (c === undefined) return;
    const built = buildMalformedMessageRaw(spec.kind, clock(s));
    if (built.direction === 'toServer') {
      c.injectToServer(built.raw, { direct: true });
      return;
    }
    c.injectFromServer(built.raw);
  },
});

const injectToServer = defineAction<
  RoomHarness,
  [
    {
      readonly clientId: string;
      readonly raw: unknown;
      readonly direct?: boolean;
    },
  ]
>({
  name: 'injectToServer',
  pool: false,
  act: (s, spec) => {
    s.kit.clients.get(spec.clientId)?.injectToServer(spec.raw, {
      ...(spec.direct === true ? { direct: true } : {}),
    });
  },
});

export const injectFromServer = defineAction<
  RoomHarness,
  [{ readonly clientId: string; readonly raw: unknown }]
>({
  name: 'injectFromServer',
  pool: false,
  act: (s, spec) => {
    s.kit.clients.get(spec.clientId)?.injectFromServer(spec.raw);
  },
});

export const setNet = defineAction<
  RoomHarness,
  [{ readonly clientId: string; readonly next: RoomNetSetArg }]
>({
  name: 'setNet',
  pool: false,
  act: (s, spec) => {
    s.kit.net(spec.clientId).set(spec.next);
  },
});

const addSpectator = defineAction<RoomHarness>({
  name: 'addSpectator',
  enabled: (s) => !s.kit.clients.has('spec0'),
  act: async (s) => {
    if (s.kit.clients.has('spec0')) return;
    await s.kit.addClient({
      id: 'spec0',
      identity: 'spectator',
      clientId: 'spec-tab',
    });
  },
});

export const LIBRARY_ACTIONS = [
  pauseNetwork,
  resumeNetwork,
  down,
  restoreNetwork,
  partition,
  crash,
  restart,
  disconnect,
  connect,
  takeOver,
  serverCrash,
  serverRestart,
  setFaults,
  asymmetricLink,
  addSpectator,
  clearLocalData,
  armCrashAt,
  malformedMessages,
] as const;

export const SCRIPTED_ACTIONS = [
  addClient,
  injectToServer,
  injectFromServer,
  setNet,
  clearFaults,
  recoverAll,
] as const;
