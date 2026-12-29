import { isMessageEnvelope } from '@platform/message-shared/message';
import type { CommitArgs } from '@platform/room-shared/room-server-types';
import type { RoomServiceReceipt } from '@platform/room-shared/room-service';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type {
  HandleResult,
  RoomCommand,
  RoomCommandPayload,
  RoomError,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';

export async function processInjectedCommand<
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(args: {
  readonly command: {
    readonly id: string;
    readonly payload: C;
    readonly identity: unknown;
  };
  readonly storage: RoomStorage;
  readonly topic: string;
  readonly now: () => number;
  readonly state: () => RoomState;
  readonly lastSeq: () => number;
  readonly authorize: (command: RoomCommand<C>) => Promise<RoomError | null>;
  readonly handle: (command: RoomCommand<C>) => HandleResult<E>;
  readonly reject: (id: string, error: RoomError) => Promise<void>;
  readonly commit: (commit: CommitArgs<E>) => Promise<void>;
}): Promise<RoomServiceReceipt> {
  const commandId = args.command.id;
  const prior = await args.storage.getDedupOutcome(args.topic, commandId);
  if (prior?.kind === 'rejected') return { ok: false, error: prior.error };
  if (prior?.kind === 'committed')
    return accepted(args.state(), prior.entries[0]?.seq === 1);
  const command = {
    id: commandId,
    ts: args.now(),
    payload: args.command.payload,
  };
  const denied = isMessageEnvelope(command.payload)
    ? await args.authorize(command)
    : {
        type: ROOM_ERROR_TYPE.invalidCommand,
        reason: 'not a valid message envelope',
      };
  if (denied !== null) {
    await args.reject(commandId, denied);
    return { ok: false, error: denied };
  }
  const result = args.handle(command);
  if (!result.ok) {
    await args.reject(commandId, result.error);
    return result;
  }
  const { events, effects = [] } = result;
  const isFirst = events.length > 0 && args.lastSeq() === 0;
  if (events.length + effects.length > 0)
    await args.commit({
      actor: { id: String(args.command.identity), clientId: 'scheduler' },
      commandId,
      events,
      effects,
    });
  return accepted(args.state(), isFirst);
}

function accepted(state: RoomState, isFirst: boolean): RoomServiceReceipt {
  return { ok: true, state, ...(isFirst ? { isFirst } : {}) };
}
