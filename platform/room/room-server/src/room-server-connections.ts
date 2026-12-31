import {
  type RoomConnection,
  rejectedFrame,
} from '@platform/room-shared/room-server-types';
import { ROOM_ERROR_TYPE, type RoomActor } from '@platform/room-shared/types';

export function hasAuthority(
  connections: ReadonlyMap<string, RoomConnection>
): boolean {
  for (const connection of connections.values())
    if (connection.view.mode === 'authority') return true;
  return false;
}

export function participates(
  connection: RoomConnection,
  authority: boolean
): boolean {
  const mode = connection.view.mode;
  return (
    mode === 'full' ||
    mode === 'authority' ||
    ((mode === 'dependent' || mode === 'dependent-read') && authority)
  );
}

export function readsHistory(
  connection: RoomConnection,
  authority: boolean
): boolean {
  return (
    connection.view.mode === 'dependent-read' ||
    participates(connection, authority)
  );
}

function connectionRefusal(
  connection: RoomConnection,
  authority: boolean
): string | null {
  const view = connection.view;
  return view.mode === 'presence' ||
    ((view.mode === 'dependent' || view.mode === 'dependent-read') &&
      !authority)
    ? view.reason
    : null;
}

export function refuseConnectionCommand(
  connection: RoomConnection,
  connections: ReadonlyMap<string, RoomConnection>,
  commandId: string
): boolean {
  const reason = connectionRefusal(connection, hasAuthority(connections));
  if (reason === null) return false;
  connection.send(
    rejectedFrame(commandId, { type: ROOM_ERROR_TYPE.unauthorized, reason })
  );
  return true;
}

export function participatingConnections(
  connections: ReadonlyMap<string, RoomConnection>
): readonly RoomConnection[] {
  const authority = hasAuthority(connections);
  return [...connections.values()].filter((connection) =>
    participates(connection, authority)
  );
}

export function participatingRoster(
  connections: ReadonlyMap<string, RoomConnection>
): readonly RoomActor[] {
  return participatingConnections(connections).map(
    (connection) => connection.actor
  );
}

export function liveRoster(
  connections: ReadonlyMap<string, RoomConnection>
): readonly RoomActor[] {
  const authority = hasAuthority(connections);
  return [...connections.values()]
    .filter((connection) => readsHistory(connection, authority))
    .map((connection) => connection.actor);
}

export function refuseLiveSignal(
  connection: RoomConnection,
  connections: ReadonlyMap<string, RoomConnection>,
  commandId: string
): boolean {
  if (readsHistory(connection, hasAuthority(connections))) return false;
  return refuseConnectionCommand(connection, connections, commandId);
}

export function changedPresence(
  previous: string,
  roster: readonly RoomActor[]
): { readonly key: string; readonly present: readonly string[] } | null {
  const present = [...new Set(roster.map((actor) => actor.id))].sort();
  const key = JSON.stringify(
    roster.map(({ id, clientId }) => JSON.stringify([id, clientId])).sort()
  );
  return key === previous ? null : { key, present };
}

export function connectionIdsForActor(
  connections: ReadonlyMap<string, RoomConnection>,
  actorId: string,
  clientId: string
): readonly string[] {
  const out: string[] = [];
  for (const conn of connections.values())
    if (conn.actor.id === actorId && conn.actor.clientId === clientId)
      out.push(conn.id);
  return out;
}

export function detachConnection(
  connections: Map<string, RoomConnection>,
  id: string,
  onDeparted: (conn: RoomConnection, authorityBefore: boolean) => void
): boolean {
  const conn = connections.get(id);
  if (conn === undefined) return false;
  const authority = hasAuthority(connections);
  connections.delete(id);
  onDeparted(conn, authority);
  return true;
}

export function disconnectConnections(
  connections: Map<string, RoomConnection>,
  identity: string | null,
  onDeparted: (conn: RoomConnection, authorityBefore: boolean) => void
): boolean {
  const authority = hasAuthority(connections);
  const removed: RoomConnection[] = [];
  for (const conn of [...connections.values()])
    if (identity === null || conn.actor.id === identity) {
      connections.delete(conn.id);
      removed.push(conn);
    }
  for (const conn of removed) onDeparted(conn, authority);
  return removed.length > 0;
}
