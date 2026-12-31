import { isMessageEnvelope } from '@platform/message-shared/message';
import {
  type CommitArgs,
  type RoomConnection,
  rejectedFrame,
} from '@platform/room-shared/room-server-types';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type {
  HandleResult,
  RoomCommand,
  RoomError,
  RoomEvent,
} from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import type { WireCommand } from '@platform/room-shared/wire';
import { refuseConnectionCommand } from './room-server-connections';
import { requireEvents } from './room-server-entries';
import { sendDedupReplay } from './room-server-fanout';
import { sessionDenial } from './session-grant';

type Refusal = readonly [
  commandId: string,
  error: RoomError,
  send: RoomConnection['send'] | null,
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
  ) => Parameters<typeof sendDedupReplay>[3];
  readonly authorize: (
    command: RoomCommand,
    grants: readonly string[]
  ) => Promise<RoomError | null>;
  readonly handle: (command: RoomCommand) => HandleResult;
  readonly reject: RejectCommand;
  readonly commit: (args: CommitArgs<RoomEvent>) => Promise<void>;
};

const INVALID_ENVELOPE_ERROR: RoomError = {
  type: ROOM_ERROR_TYPE.invalidCommand,
  reason: 'not a valid message envelope',
};

const UNDECIDED_ERROR: RoomError = {
  type: ROOM_ERROR_TYPE.internal,
  reason: 'the room could not decide this command',
};

export async function processRoomCommand(
  args: ProcessRoomCommandArgs
): Promise<void> {
  const conn = args.connection;
  if (conn === undefined) return;
  const commandId = args.parsed.id;
  const prior = await args.storage.getDedupOutcome(args.topic, commandId);
  if (args.connections.get(conn.id) !== conn) return;
  if (prior !== null && conn.view.mode !== 'presence') {
    sendDedupReplay(conn.send, commandId, prior, args.view(conn));
    return;
  }
  if (refuseConnectionCommand(conn, args.connections, commandId)) return;
  if (!isMessageEnvelope(args.parsed.payload)) {
    await args.reject(commandId, INVALID_ENVELOPE_ERROR, conn.send);
    return;
  }
  const command = receivedCommand(args.parsed, {
    payload: args.parsed.payload,
    clientId: conn.actor.clientId,
    ts: args.now(),
  });
  if (await refuseUnadmitted(args, conn, command)) return;
  const { result, failure } = decisionOn(args, command);
  if (result === null) {
    await args.reject(commandId, UNDECIDED_ERROR, conn.send);
    throw failure;
  }
  if (!result.ok) {
    await args.reject(commandId, result.error, conn.send);
    return;
  }
  await args.commit(commitOf(conn, command, result));
}

function commitOf(
  { actor }: RoomConnection,
  { id, madeAt }: RoomCommand,
  { events, effects = [] }: Extract<HandleResult, { ok: true }>
): CommitArgs<RoomEvent> {
  return {
    actor,
    commandId: id,
    events,
    effects,
    ...(madeAt === undefined ? {} : { madeAt }),
  };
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

async function refuseUnadmitted(
  args: ProcessRoomCommandArgs,
  conn: RoomConnection,
  command: RoomCommand
): Promise<boolean> {
  const denied = await args.authorize(command, conn.grants);
  if (args.connections.get(conn.id) !== conn) return true;
  if (refuseConnectionCommand(conn, args.connections, command.id)) return true;
  const refusal = sessionDenial(denied, conn.grants, args.now());
  if (refusal === null) return false;
  if (denied === null) conn.send(rejectedFrame(command.id, refusal));
  else await args.reject(command.id, refusal, conn.send);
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

export function commandRefusals(
  storage: RoomStorage,
  topic: string,
  log: { readonly lastSeq: number }
): RefuseCommand {
  return (commandId, error, send) => {
    const isKept = log.lastSeq > 0;
    return async () => {
      if (isKept)
        await storage.putDedupOutcome(topic, commandId, {
          kind: 'rejected',
          error,
        });
      if (send !== null) send(rejectedFrame(commandId, error));
    };
  };
}
