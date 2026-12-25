import type { Message } from '@platform/message-shared/message';
import { isPlainRecord } from '@platform/message-shared/message';
import { AddOne, gameRoomModule } from '@platform/room-harness/game-room';
import { RoomServer } from '@platform/room-server/room-server';
import type { RoomServerConfig } from '@platform/room-shared/room-server-types';
import type { RoomModule, RoomState } from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import { CountingRoomStorage } from './counting-room-storage';
import { testPorts } from './ports';

export type Connection = {
  readonly id: string;
  readonly frames: unknown[];
};

export type ServerRig = {
  readonly server: RoomServer<RoomState, Message, Message, string>;
  readonly storage: CountingRoomStorage;
  readonly connections: Map<string, Connection>;
  readonly tipReadsAtStart: number;
};

export type StartServerOpts = {
  readonly storage?: CountingRoomStorage;
  readonly module?: RoomModule<RoomState, Message, Message, string>;
  readonly effectHandlers?: RoomServerConfig<
    RoomState,
    Message,
    Message,
    string
  >['effectHandlers'];
  readonly authorize?: RoomServerConfig<
    RoomState,
    Message,
    Message,
    string
  >['authorize'];
};

export async function startServer(
  opts: StartServerOpts = {}
): Promise<ServerRig> {
  const storage = opts.storage ?? new CountingRoomStorage();
  const server = new RoomServer<RoomState, Message, Message, string>({
    topic: 'room:1',
    module: opts.module ?? gameRoomModule,
    storage,
    clock: testPorts().clock,
    ...(opts.effectHandlers && { effectHandlers: opts.effectHandlers }),
    ...(opts.authorize !== undefined ? { authorize: opts.authorize } : {}),
  });
  await server.ready;
  return {
    server,
    storage,
    connections: new Map(),
    tipReadsAtStart: storage.lastSeqReads,
  };
}

export function connectPerson(
  rig: ServerRig,
  person: string,
  grants: readonly string[] = []
): Connection {
  const connection: Connection = { id: person, frames: [] };
  rig.server.attach({
    id: person,
    send: (frame) => connection.frames.push(frame),
    actor: { id: person, clientId: person },
    ...{ grants },
  });
  rig.connections.set(person, connection);
  return connection;
}

export function connection(rig: ServerRig, person: string): Connection {
  const found = rig.connections.get(person);
  if (found === undefined) throw new Error(`${person} is not connected`);
  return found;
}

export function addOneCommand(id: string): Record<string, unknown> {
  return {
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.command,
    id,
    ts: 1,
    payload: AddOne({}),
  };
}

export function framesOfKind(
  frames: readonly unknown[],
  kind: string
): readonly unknown[] {
  return frames.filter((f) => isPlainRecord(f) && f['kind'] === kind);
}
