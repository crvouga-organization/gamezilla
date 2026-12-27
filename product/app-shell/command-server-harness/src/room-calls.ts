import type {
  RoomServicePort,
  RoomServiceReceipt,
} from '@platform/room-shared/room-service';
import {
  createFaultSlot,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import { LATE_BY_MS } from './command-faults';
import { Outage } from './outage';
import type { Travel } from './travel';

export type CallTrouble =
  | { readonly kind: 'fails' }
  | { readonly kind: 'loses its answer' }
  | { readonly kind: 'arrives late'; readonly ms: number };

export type RoomCalls = {
  readonly rooms: RoomServicePort;
  readonly expect: (trouble: CallTrouble, at?: number) => void;
  readonly expected: () => CallTrouble['kind'] | null;
  readonly calm: () => void;
};

type Attempt = () => Promise<RoomServiceReceipt>;

function callChoice(trouble: CallTrouble) {
  if (trouble.kind === 'arrives late')
    return { action: 'nextRoomCallIsLate', args: [trouble.ms] };
  if (trouble.kind === 'fails') return { action: 'nextRoomCallFails' };
  return { action: 'nextRoomCallLosesItsAnswer', phase: 'before-ack' as const };
}

export function createRoomCalls(args: {
  readonly rooms: RoomServicePort;
  readonly travel: Travel;
  readonly faults: FaultRecorder;
  readonly mayBeLate: () => boolean;
}): RoomCalls {
  const { rooms, travel, mayBeLate } = args;
  const slot = createFaultSlot<CallTrouble>(args.faults);
  const carry = async (attempt: Attempt): Promise<RoomServiceReceipt> => {
    const delayable = mayBeLate();
    if (!slot.pending()) {
      slot.offer('call', [
        callChoice({ kind: 'fails' }),
        callChoice({ kind: 'loses its answer' }),
      ]);
      if (delayable)
        slot.offer(
          'delayable-call',
          LATE_BY_MS.map((ms) => callChoice({ kind: 'arrives late', ms }))
        );
    }
    const trouble = slot.take(
      delayable || slot.pending()?.kind !== 'arrives late'
    );
    if (trouble?.value.kind === 'fails') {
      trouble.fire();
      throw new Outage('the room cannot be reached');
    }
    if (trouble?.value.kind === 'arrives late') {
      trouble.fire();
      await travel.wait(trouble.value.ms);
    }
    await travel.turn();
    const receipt = await attempt();
    if (trouble?.value.kind === 'loses its answer') {
      trouble.fire();
      throw new Outage('the answer of the room was lost');
    }
    return receipt;
  };
  return {
    rooms: {
      ...rooms,
      send: (topic, commandId, command) =>
        carry(() => rooms.send(topic, commandId, command)),
      sendAndDisconnect: (topic, commandId, command, identity) =>
        carry(() =>
          rooms.sendAndDisconnect(topic, commandId, command, identity)
        ),
    },
    expect: (trouble, at) => slot.expect(trouble, callChoice(trouble), at),
    expected: () => slot.pending()?.kind ?? null,
    calm: slot.calm,
  };
}
