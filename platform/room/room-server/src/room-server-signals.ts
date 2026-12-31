import { isMessageEnvelope } from '@platform/message-shared/message';
import type { RoomConnection } from '@platform/room-shared/room-server-types';
import {
  emitTamperRefusal,
  type RoomTamperSink,
  rejectedFrame,
} from '@platform/room-shared/room-server-types';
import type { RoomSignalHandler } from '@platform/room-shared/signals';
import type {
  RoomCommand,
  RoomCommandPayload,
  RoomError,
} from '@platform/room-shared/types';
import { isSessionExpired, ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import {
  hasAuthority,
  readsHistory,
  refuseConnectionCommand,
  refuseLiveSignal,
} from './room-server-connections';
import { broadcastToConnections } from './room-server-fanout';
import { sessionDenial, sessionGrantValid } from './session-grant';

function closeExpiredSignalConnection(
  connections: Map<string, RoomConnection>,
  connection: RoomConnection,
  onTamper?: RoomTamperSink
): void {
  connections.delete(connection.id);
  emitTamperRefusal(
    {
      code: 'session_expired_socket',
      layer: 'room-server',
      reason: 'closing connection with expired session grant on signal',
    },
    onTamper
  );
  connection.close?.(4001, 'session expired');
}

function isExpiredDenial(
  denied: RoomError | null,
  refusal: RoomError | null
): boolean {
  return denied === null && refusal !== null && isSessionExpired(refusal);
}

function signalError(
  refusal: RoomError | null,
  hasHandler: boolean
): RoomError | null {
  if (refusal !== null) return refusal;
  if (hasHandler) return null;
  return {
    type: ROOM_ERROR_TYPE.invalidCommand,
    reason: 'this room does not accept signals',
  };
}

function isLiveConnection(
  connections: Map<string, RoomConnection>,
  connection: RoomConnection,
  commandId: string,
  live: boolean | undefined
): boolean {
  if (connections.get(connection.id) !== connection) return false;
  const refuse = live === true ? refuseLiveSignal : refuseConnectionCommand;
  return !refuse(connection, connections, commandId);
}

export async function receiveRoomSignal<Identity>(args: {
  readonly connections: Map<string, RoomConnection>;
  readonly connection: RoomConnection;
  readonly command: RoomCommand;
  readonly identity: Identity;
  readonly now: () => number;
  readonly authorize: (
    command: RoomCommand,
    grants: readonly string[]
  ) => Promise<RoomError | null>;
  readonly handler: RoomSignalHandler<Identity> | undefined;
  readonly live?: boolean;
  readonly onTamper?: RoomTamperSink;
}): Promise<void> {
  const { connection } = args;
  const command = { ...args.command, clientId: connection.actor.clientId };
  if (!isLiveConnection(args.connections, connection, command.id, args.live))
    return;
  const denied = await args.authorize(command, connection.grants);
  if (!isLiveConnection(args.connections, connection, command.id, args.live))
    return;
  const refusal = sessionDenial(denied, connection.grants, args.now());
  const error =
    signalError(refusal, args.handler !== undefined) ??
    (await args.handler?.(command, args.identity, connection.actor)) ??
    null;
  if (error !== null) connection.send(rejectedFrame(command.id, error));
  if (isExpiredDenial(denied, refusal))
    closeExpiredSignalConnection(args.connections, connection, args.onTamper);
}

export function publishRoomSignal(args: {
  readonly connections: Map<string, RoomConnection>;
  readonly payload: RoomCommandPayload;
  readonly now: number;
  readonly audience: readonly string[] | undefined;
}): void {
  if (!isMessageEnvelope(args.payload))
    throw new Error('room signal must be a Message envelope');
  const authority = hasAuthority(args.connections);
  broadcastToConnections(
    args.connections,
    {
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.signal,
      payload: args.payload,
    },
    (connection) =>
      readsHistory(connection, authority) &&
      sessionGrantValid(connection.grants, args.now) &&
      (args.audience === undefined ||
        args.audience.includes(connection.actor.id))
  );
}
