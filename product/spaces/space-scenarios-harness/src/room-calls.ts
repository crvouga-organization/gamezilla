import type {
  RoomServicePort,
  RoomServiceReceipt,
} from '@platform/room-shared/room-service';
import {
  createFaultSlot,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type {
  Clock,
  Timers,
} from '@platform/test-runtime-shared/resting-timers';
import { ApplySpaceMembership } from '@product/spaces-shared/space-service-command';
import { HOST } from './space-people';

export const LATE_BY_MS = [50, 800, 4_000, 20_000] as const;

export type CallTrouble =
  | { readonly kind: 'fails' }
  | { readonly kind: 'arrives late'; readonly ms: number }
  | { readonly kind: 'loses its answer' }
  | { readonly kind: 'outlives the worker'; readonly arrives: boolean };

export type RoomCalls = {
  readonly rooms: RoomServicePort;
  readonly expect: (trouble: CallTrouble, at?: number) => void;
  readonly expected: () => CallTrouble['kind'] | null;
  readonly closeFor: (ms: number) => void;
  readonly isClosed: () => boolean;
  readonly calm: () => void;
  readonly arriving: () => number;
  readonly late: () => number;
};

type RoomCommand = Parameters<RoomServicePort['send']>[2];

type CallState = {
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

function choice(trouble: CallTrouble) {
  switch (trouble.kind) {
    case 'fails':
      return { action: 'nextCallFails' };
    case 'loses its answer':
      return { action: 'nextAnswerIsLost', phase: 'before-ack' as const };
    case 'arrives late':
      return { action: 'nextCallIsLate', args: [trouble.ms] };
    case 'outlives the worker':
      return { action: 'workerStopsDuringTheCall', args: [trouble.arrives] };
  }
}

const IMMEDIATE = [
  choice({ kind: 'fails' }),
  choice({ kind: 'loses its answer' }),
];
const DELAYED = [
  ...LATE_BY_MS.map((ms) => choice({ kind: 'arrives late', ms })),
  ...[false, true].map((arrives) =>
    choice({ kind: 'outlives the worker', arrives })
  ),
];

function callFaults(faults: FaultRecorder) {
  const slot = createFaultSlot<CallTrouble>(faults);
  return {
    expect: (trouble: CallTrouble, at?: number) =>
      slot.expect(trouble, choice(trouble), at),
    expected: () => slot.pending()?.kind ?? null,
    calm: slot.calm,
    take(command: RoomCommand) {
      const canWait = !foundsTheSpace(command);
      const armed = slot.pending();
      if (!armed) {
        slot.offer('calls', IMMEDIATE);
        if (canWait) slot.offer('calls-outside-transaction', DELAYED);
      }
      return slot.take(
        canWait || armed?.kind === 'fails' || armed?.kind === 'loses its answer'
      );
    },
  };
}

function carrier(
  calls: ReturnType<typeof callFaults>,
  isClosed: () => boolean,
  travels: ReturnType<typeof onTheWay>
) {
  return async (
    command: RoomCommand,
    call: () => Promise<RoomServiceReceipt>
  ): Promise<RoomServiceReceipt> => {
    if (isClosed()) throw new Error('the room cannot be reached');
    const fault = calls.take(command);
    if (fault?.value.kind === 'fails') {
      fault.fire();
      throw new Error('the room cannot be reached');
    }
    if (fault?.value.kind === 'arrives late') fault.fire();
    await travels(fault?.value ?? null);
    if (fault?.value.kind === 'outlives the worker') {
      if (fault.value.arrives) await call();
      fault.fire();
      return neverAnswered();
    }
    const receipt = await call();
    if (fault?.value.kind === 'loses its answer') {
      fault.fire();
      throw new Error('the answer of the room was lost');
    }
    return receipt;
  };
}

export function createRoomCalls(args: {
  readonly rooms: RoomServicePort;
  readonly clock: Clock;
  readonly faults: FaultRecorder;
  readonly timers: Timers;
}): RoomCalls {
  const { rooms, clock, timers } = args;
  const state: CallState = {
    opensAtMs: 0,
    arriving: 0,
    late: 0,
  };
  const isClosed = (): boolean => clock.now() < state.opensAtMs;
  const calls = callFaults(args.faults);
  const carry = carrier(calls, isClosed, onTheWay(state, timers));
  return {
    rooms: {
      ...rooms,
      send: (topic, commandId, command, options) =>
        carry(command, () => rooms.send(topic, commandId, command, options)),
      sendAndDisconnect: (topic, commandId, command, ...rest) =>
        carry(command, () =>
          rooms.sendAndDisconnect(topic, commandId, command, ...rest)
        ),
    },
    expect: calls.expect,
    expected: calls.expected,
    closeFor: (ms) => {
      state.opensAtMs = clock.now() + ms;
    },
    isClosed,
    calm: () => {
      calls.calm();
      state.opensAtMs = 0;
    },
    arriving: () => state.arriving,
    late: () => state.late,
  };
}
