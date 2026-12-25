import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import type {
  Clock,
  Timers,
} from '@pkgs/harness-root-shared-ts/resting-timers';
import type {
  RoomServicePort,
  RoomServiceReceipt,
} from '@pkgs/room-root-shared-ts/room-service';
import { HOST } from './space-people';

export type CallTrouble =
  | { readonly kind: 'fails' }
  | { readonly kind: 'arrives late'; readonly ms: number }
  | { readonly kind: 'loses its answer' }
  | { readonly kind: 'outlives the worker'; readonly arrives: boolean };

export type RoomCalls = {
  readonly rooms: RoomServicePort;
  readonly expect: (trouble: CallTrouble) => void;
  readonly expected: () => CallTrouble['kind'] | null;
  readonly closeFor: (ms: number) => void;
  readonly isClosed: () => boolean;
  readonly calm: () => void;
  readonly arriving: () => number;
  readonly late: () => number;
};

type RoomCommand = Parameters<RoomServicePort['send']>[2];

type CallState = {
  trouble: CallTrouble | null;
  opensAtMs: number;
  arriving: number;
  late: number;
};

export function pauseOf(timers: Timers): (ms: number) => Promise<void> {
  return (ms) =>
    new Promise((resolve) => {
      timers.setTimeout(resolve, ms);
    });
}

function neverAnswered(): Promise<never> {
  return new Promise(() => undefined);
}

function onTheWay(
  state: CallState,
  timers: Timers
): (trouble: CallTrouble | null) => Promise<void> {
  const pause = pauseOf(timers);
  return async (trouble) => {
    if (trouble?.kind === 'arrives late') {
      state.late += 1;
      await pause(trouble.ms);
      state.late -= 1;
    }
    state.arriving += 1;
    await pause(0);
    state.arriving -= 1;
  };
}

function foundsTheSpace(command: RoomCommand): boolean {
  return (
    ApplySpaceMembership.is(command) &&
    command.payload.memberId === HOST &&
    command.payload.change === 'joined'
  );
}

function takesLong({ kind }: CallTrouble): boolean {
  return kind === 'arrives late' || kind === 'outlives the worker';
}

function troubleFor(
  state: CallState,
  command: RoomCommand
): CallTrouble | null {
  const { trouble } = state;
  const holdsTheDatabase = foundsTheSpace(command);
  if (trouble === null || (holdsTheDatabase && takesLong(trouble))) return null;
  state.trouble = null;
  return trouble;
}

export function createRoomCalls(args: {
  readonly rooms: RoomServicePort;
  readonly clock: Clock;
  readonly timers: Timers;
}): RoomCalls {
  const { rooms, clock, timers } = args;
  const state: CallState = {
    trouble: null,
    opensAtMs: 0,
    arriving: 0,
    late: 0,
  };
  const isClosed = (): boolean => clock.now() < state.opensAtMs;
  const travels = onTheWay(state, timers);
  const carry = async (
    command: RoomCommand,
    call: () => Promise<RoomServiceReceipt>
  ): Promise<RoomServiceReceipt> => {
    const trouble = troubleFor(state, command);
    if (isClosed() || trouble?.kind === 'fails')
      throw new Error('the room cannot be reached');
    await travels(trouble);
    if (trouble?.kind === 'outlives the worker' && !trouble.arrives)
      return neverAnswered();
    const receipt = await call();
    if (trouble?.kind === 'outlives the worker') return neverAnswered();
    if (trouble?.kind === 'loses its answer')
      throw new Error('the answer of the room was lost');
    return receipt;
  };
  return {
    rooms: {
      ...rooms,
      send: (topic, commandId, command) =>
        carry(command, () => rooms.send(topic, commandId, command)),
      sendAndDisconnect: (topic, commandId, command, identity) =>
        carry(command, () =>
          rooms.sendAndDisconnect(topic, commandId, command, identity)
        ),
    },
    expect: (trouble) => {
      state.trouble = trouble;
    },
    expected: () => state.trouble?.kind ?? null,
    closeFor: (ms) => {
      state.opensAtMs = clock.now() + ms;
    },
    isClosed,
    calm: () => {
      state.trouble = null;
      state.opensAtMs = 0;
    },
    arriving: () => state.arriving,
    late: () => state.late,
  };
}
