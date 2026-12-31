import { isMessageEnvelope } from '@platform/message-shared/message';
import {
  type CommitArgs,
  emitTamperRefusal,
  type RoomConnection,
  type RoomTamperSink,
  rejectedFrame,
} from '@platform/room-shared/room-server-types';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type {
  HandleResult,
  RoomCommand,
  RoomError,
  RoomEvent,
} from '@platform/room-shared/types';
import { isSessionExpired, ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import type { WireCommand } from '@platform/room-shared/wire';
import { refuseConnectionCommand } from './room-server-connections';
import { requireEvents } from './room-server-entries';
import { sendDedupReplay } from './room-server-fanout';
import { sessionDenial } from './session-grant';

export const MAX_REFUSALS_PER_CONNECTION = 32;
export const MAX_PERSISTED_REFUSALS_PER_ROOM = 256;
const WS_CLOSE_SESSION_EXPIRED = 4001;

type Refusal = readonly [
  commandId: string,
  error: RoomError,
  send: RoomConnection['send'] | null,
  actorId?: string,
];
export type RejectCommand = (...refusal: Refusal) => Promise<void>;
export type RefuseCommand = (...refusal: Refusal) => () => Promise<void>;

export type ProcessRoomCommandArgs = {
  readonly connection: RoomConnection | undefined;
  readonly connections: Map<string, RoomConnection>;
  readonly storage: RoomStorage;
  readonly topic: string;
  readonly parsed: WireCommand;
  readonly now: () => number;
  readonly view: (
    connection: RoomConnection
  ) => Parameters<typeof sendDedupReplay>[3]['view'];
  readonly authorize: (
    command: RoomCommand,
    grants: readonly string[]
  ) => Promise<RoomError | null>;
  readonly admit?: (command: RoomCommand) => Promise<RoomError | null>;
  readonly handle: (command: RoomCommand) => HandleResult;
  readonly reject: RejectCommand;
  readonly commit: (args: CommitArgs<RoomEvent>) => Promise<void>;
  readonly onTamper?: RoomTamperSink;
};

const INVALID_ENVELOPE_ERROR: RoomError = {
  type: ROOM_ERROR_TYPE.invalidCommand,
  reason: 'not a valid message envelope',
};

const UNDECIDED_ERROR: RoomError = {
  type: ROOM_ERROR_TYPE.internal,
  reason: 'the room could not decide this command',
};

const refusedBySender = new WeakMap<RoomConnection['send'], Set<string>>();

function getSenderRefusals(send: RoomConnection['send']): Set<string> {
  let seen = refusedBySender.get(send);
  if (seen === undefined) {
    seen = new Set();
    refusedBySender.set(send, seen);
  }
  return seen;
}

export async function processRoomCommand(
  args: ProcessRoomCommandArgs
): Promise<void> {
  const conn = args.connection;
  if (conn === undefined) return;
  const commandId = args.parsed.id;
  const prior = await args.storage.getDedupOutcome(args.topic, commandId);
  if (args.connections.get(conn.id) !== conn) return;
  if (prior !== null && conn.view.mode !== 'presence') {
    sendDedupReplay(conn.send, commandId, prior, {
      view: args.view(conn),
      actorId: conn.actor.id,
      ...(args.onTamper === undefined ? {} : { onTamper: args.onTamper }),
    });
    return;
  }
  if (refuseConnectionCommand(conn, args.connections, commandId)) return;
  if (!isMessageEnvelope(args.parsed.payload)) {
    await args.reject(
      commandId,
      INVALID_ENVELOPE_ERROR,
      conn.send,
      conn.actor.id
    );
    return;
  }
  const command = receivedCommand(args.parsed, {
    payload: args.parsed.payload,
    clientId: conn.actor.clientId,
    ts: args.now(),
  });
  if (await refuseUnadmitted(args, conn, command)) return;
  await applyDecision(args, conn, command);
}

function commitOf(
  { actor }: RoomConnection,
  { id }: RoomCommand,
  { events, effects = [] }: Extract<HandleResult, { ok: true }>
): CommitArgs<RoomEvent> {
  return { actor, commandId: id, events, effects };
}

function receivedCommand(
  { id, waitedMs }: WireCommand,
  received: Omit<RoomCommand, 'id' | 'madeAt'>
): RoomCommand {
  return {
    id,
    ...received,
    ...(waitedMs === undefined
      ? {}
      : { madeAt: Math.max(0, received.ts - waitedMs) }),
  };
}

function decisionOn(
  { handle }: Pick<ProcessRoomCommandArgs, 'handle'>,
  command: RoomCommand
): { readonly result: HandleResult | null; readonly failure?: unknown } {
  try {
    const result = handle(command);
    if (result.ok) requireEvents(result.events);
    return { result };
  } catch (failure) {
    return { result: null, failure };
  }
}

async function applyDecision(
  args: ProcessRoomCommandArgs,
  conn: RoomConnection,
  command: RoomCommand
): Promise<void> {
  const { result, failure } = decisionOn(args, command);
  if (result === null) {
    await args.reject(command.id, UNDECIDED_ERROR, conn.send, conn.actor.id);
    throw failure;
  }
  if (!result.ok) {
    await args.reject(command.id, result.error, conn.send, conn.actor.id);
    return;
  }
  await args.commit(commitOf(conn, command, result));
}

function expireSocket(
  args: Pick<ProcessRoomCommandArgs, 'connections' | 'onTamper'>,
  conn: RoomConnection,
  commandId: string,
  refusal: RoomError
): void {
  conn.send(rejectedFrame(commandId, refusal));
  args.connections.delete(conn.id);
  emitTamperRefusal(
    {
      code: 'session_expired_socket',
      layer: 'room-server',
      reason: 'closing connection with expired session grant',
    },
    args.onTamper
  );
  conn.close?.(WS_CLOSE_SESSION_EXPIRED, 'session expired');
}

async function refuseByModule(
  args: ProcessRoomCommandArgs,
  conn: RoomConnection,
  command: RoomCommand,
  admit: NonNullable<ProcessRoomCommandArgs['admit']>
): Promise<boolean> {
  let error: RoomError | null;
  try {
    error = await admit(command);
  } catch (failure) {
    if (args.connections.get(conn.id) === conn)
      await args.reject(command.id, UNDECIDED_ERROR, conn.send, conn.actor.id);
    throw failure;
  }
  if (args.connections.get(conn.id) !== conn) return true;
  if (refuseConnectionCommand(conn, args.connections, command.id)) return true;
  const expired = sessionDenial(null, conn.grants, args.now());
  if (expired !== null) {
    if (isSessionExpired(expired))
      expireSocket(args, conn, command.id, expired);
    else conn.send(rejectedFrame(command.id, expired));
    return true;
  }
  if (error === null) return false;
  await args.reject(command.id, error, conn.send, conn.actor.id);
  return true;
}

async function refuseUnadmitted(
  args: ProcessRoomCommandArgs,
  conn: RoomConnection,
  command: RoomCommand
): Promise<boolean> {
  const denied = await args.authorize(command, conn.grants);
  if (args.connections.get(conn.id) !== conn) return true;
  if (refuseConnectionCommand(conn, args.connections, command.id)) return true;
  const refusal = sessionDenial(denied, conn.grants, args.now());
  if (refusal === null) {
    return args.admit === undefined
      ? false
      : refuseByModule(args, conn, command, args.admit);
  }
  if (denied === null && isSessionExpired(refusal)) {
    expireSocket(args, conn, command.id, refusal);
  } else if (denied === null) conn.send(rejectedFrame(command.id, refusal));
  else await args.reject(command.id, refusal, conn.send, conn.actor.id);
  return true;
}

export async function processRoomCommands(args: {
  readonly commands: readonly WireCommand[];
  readonly together: (work: () => Promise<void>) => Promise<void>;
  readonly process: (
    command: WireCommand,
    reject: RejectCommand
  ) => Promise<void>;
  readonly refuse: RefuseCommand;
}): Promise<void> {
  const failures: unknown[] = [];
  const refusals: ReturnType<RefuseCommand>[] = [];
  const refuseLater: RejectCommand = async (...refusal) => {
    refusals.push(args.refuse(...refusal));
  };
  await args.together(async () => {
    for (const command of args.commands)
      await args.process(command, refuseLater).catch((error: unknown) => {
        failures.push(error);
      });
  });
  for (const tell of refusals) await tell();
  if (failures.length > 0) throw failures[0];
}

function canPersistRefusal(args: {
  readonly commandId: string;
  readonly persisted: Set<string>;
  readonly send: RoomConnection['send'] | null;
  readonly state: { warnedRoom: boolean };
  readonly onTamper?: RoomTamperSink;
}): boolean {
  const { commandId, persisted, send, state, onTamper } = args;
  if (persisted.has(commandId)) return false;
  if (persisted.size >= MAX_PERSISTED_REFUSALS_PER_ROOM) {
    if (!state.warnedRoom) {
      state.warnedRoom = true;
      emitTamperRefusal(
        {
          code: 'refusal_cap_reached',
          layer: 'room-server',
          reason: 'per-room refusal persistence cap reached',
          count: persisted.size,
        },
        onTamper
      );
    }
    return false;
  }
  if (send !== null) {
    const senderSeen = getSenderRefusals(send);
    if (senderSeen.has(commandId)) return false;
    if (senderSeen.size >= MAX_REFUSALS_PER_CONNECTION) {
      if (senderSeen.size === MAX_REFUSALS_PER_CONNECTION)
        emitTamperRefusal(
          {
            code: 'refusal_cap_reached',
            layer: 'room-server',
            reason: 'per-connection refusal persistence cap reached',
            count: senderSeen.size,
          },
          onTamper
        );
      return false;
    }
    senderSeen.add(commandId);
  }
  persisted.add(commandId);
  return true;
}

export function commandRefusals(
  storage: RoomStorage,
  topic: string,
  log: { readonly lastSeq: number },
  onTamper?: RoomTamperSink
): RefuseCommand {
  const persisted = new Set<string>();
  const state = { warnedRoom: false };
  return (commandId, error, send, actorId) => {
    const isKept = log.lastSeq > 0;
    return async () => {
      if (
        isKept &&
        canPersistRefusal({
          commandId,
          persisted,
          send,
          state,
          ...(onTamper === undefined ? {} : { onTamper }),
        })
      ) {
        await storage.putDedupOutcome(topic, commandId, {
          kind: 'rejected',
          error,
          ...(actorId === undefined ? {} : { actorId }),
        });
      }
      if (send !== null) send(rejectedFrame(commandId, error));
    };
  };
}
