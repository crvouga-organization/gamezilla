import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import type { CatalogAction } from '@pkgs/harness-root-shared-ts/effect';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import fc from 'fast-check';
import type { RoomHarness } from './harness';
import { ROOM_SERVER_ENDPOINT, roomClientEndpoint } from './network';
import {
  clientIds,
  connected,
  crashedIds,
  downClients,
  heldClients,
  linkUpClients,
  partitioned,
  serverCrashed,
} from './observations';
import { LIBRARY_ACTIONS } from './room-actions';

type ClientsOf = (room: RoomHarness) => readonly string[];

const openLinks: ClientsOf = (room) => {
  const held = new Set(heldClients(room));
  return linkUpClients(room).filter((id) => !held.has(id));
};

const reachingTheServer: ClientsOf = (room) => {
  const cut = new Set(partitioned(room).flatMap((pair) => pair.split('|')));
  return cut.has(ROOM_SERVER_ENDPOINT)
    ? clientIds(room).filter((id) => !cut.has(roomClientEndpoint(id)))
    : clientIds(room);
};

const withoutSocket: ClientsOf = (room) => {
  const gone = new Set([...connected(room), ...crashedIds(room)]);
  return clientIds(room).filter((id) => !gone.has(id));
};

const crashedFirst: ClientsOf = (room) => {
  const crashed = crashedIds(room);
  return crashed.length > 0 ? crashed : clientIds(room);
};

const WHERE_IT_MATTERS: Readonly<Record<string, ClientsOf>> = {
  pauseNetwork: openLinks,
  asymmetricLink: openLinks,
  down: linkUpClients,
  partition: reachingTheServer,
  disconnect: connected,
  connect: withoutSocket,
  restart: crashedFirst,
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

function effective(
  action: CatalogAction<RoomHarness>
): CatalogAction<RoomHarness> {
  const clientsOf = WHERE_IT_MATTERS[action.name];
  if (clientsOf !== undefined)
    return defineAction<RoomHarness, [string]>({
      name: action.name,
      enabled: (room) => clientsOf(room).length > 0,
      sample: (room) => gen(fc.constantFrom(...clientsOf(room))),
      act: (room, id) => action.act(room, id),
    });
  return action.name === 'restoreNetwork'
    ? { ...action, enabled: troubled }
    : action;
}

export const serverKill = defineAction<RoomHarness>({
  name: 'serverKill',
  enabled: (room) => !serverCrashed(room),
  act: (room) => room.kit.serverKill(),
});

export const EFFECTIVE_ACTIONS: readonly CatalogAction<RoomHarness>[] = [
  ...LIBRARY_ACTIONS.map(effective),
  serverKill,
];
