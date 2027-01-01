import { Assert } from '@platform/assert-shared/assert';
import { assert } from '@platform/assert-shared/singleton';
import { MAX_ROSTER_SIZE } from '@platform/room-shared/bounds';
import {
  NO_GRANTS,
  type RoomAttachment,
  type RoomConnection,
  type RoomPeer,
} from '@platform/room-shared/room-server-types';
import {
  isReservedRoomIdentity,
  withoutServiceGrant,
} from '@platform/room-shared/service-identity';
import type { RoomConnectionView } from '@platform/room-shared/types';

const crash: Assert = Assert.crash();

export type Attached = RoomConnection & {
  readonly peer: RoomPeer;
  readonly keepEntries: (entryLimit?: number) => void;
};

export function attachedConnection<Identity>(
  {
    id,
    send,
    actor,
    grants: requested,
    connectedAt,
    keepsEntries,
    close,
  }: RoomAttachment<Identity>,
  ports: {
    readonly view: (grants: readonly string[]) => RoomConnectionView;
    readonly receive: (from: Attached, raw: unknown) => Promise<void>;
    readonly leave: (leaving: Attached) => void;
    readonly onKeepsEntries:
      | ((id: string, entryLimit?: number) => void)
      | undefined;
  }
): Attached {
  const grants = withoutServiceGrant(requested ?? NO_GRANTS);
  let keeps = keepsEntries === true;
  const connection: Attached = {
    id,
    send,
    actor: { ...actor },
    grants,
    ...(connectedAt === undefined ? {} : { connectedAt }),
    view: ports.view(grants),
    ...(close === undefined ? {} : { close }),
    peer: {
      receive: (raw) => ports.receive(connection, raw),
      close: () => ports.leave(connection),
    },
    keepsEntries: () => keeps,
    keepEntries: (entryLimit) => {
      if (!keeps) ports.onKeepsEntries?.(id, entryLimit);
      keeps = true;
    },
  };
  return connection;
}

const DETACHED: RoomPeer = { receive: async () => {}, close: () => {} };

export function registeredPeer(
  connections: ReadonlyMap<string, Attached>,
  id: string,
  identity: unknown
): RoomPeer {
  const connection = connections.get(id);
  if (connection === undefined) return DETACHED;
  assert.ok(
    identity === connection.actor.id,
    'peer identity differs from the registered actor',
    { id, identity }
  );
  return connection.peer;
}

export function addRoomConnection<T extends RoomConnection>(
  connections: Map<string, T>,
  connection: T
): void {
  const actor = connection.actor;
  crash.ok(!connections.has(connection.id), 'duplicate connection id', {
    id: connection.id,
  });
  crash.ok(actor.id.length > 0, 'RoomActor.id must be non-empty', { actor });
  crash.ok(
    !isReservedRoomIdentity(actor.id),
    'RoomActor.id is reserved for the room itself and cannot be a connection',
    { actor }
  );
  crash.ok(actor.clientId.length > 0, 'RoomActor.clientId must be non-empty', {
    actor,
  });
  if (connections.size >= MAX_ROSTER_SIZE)
    throw new Error(
      `Tiger: roster full (MAX_ROSTER_SIZE=${String(MAX_ROSTER_SIZE)})`
    );
  connections.set(connection.id, connection);
}
