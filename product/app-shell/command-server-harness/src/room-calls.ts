import type {
  RoomServicePort,
  RoomServiceReceipt,
} from '@pkgs/room-root-shared-ts/room-service';
import { Outage } from './outage';
import type { Travel } from './travel';

export type CallTrouble =
  | { readonly kind: 'fails' }
  | { readonly kind: 'loses its answer' }
  | { readonly kind: 'arrives late'; readonly ms: number };

export type RoomCalls = {
  readonly rooms: RoomServicePort;
  readonly expect: (trouble: CallTrouble) => void;
  readonly expected: () => CallTrouble['kind'] | null;
  readonly calm: () => void;
};

type Attempt = () => Promise<RoomServiceReceipt>;

export function createRoomCalls(args: {
  readonly rooms: RoomServicePort;
  readonly travel: Travel;
  readonly mayBeLate: () => boolean;
}): RoomCalls {
  const { rooms, travel, mayBeLate } = args;
  const state: { trouble: CallTrouble | null } = { trouble: null };
  const troubleNow = (): CallTrouble | null => {
    const { trouble } = state;
    if (trouble?.kind === 'arrives late' && !mayBeLate()) return null;
    state.trouble = null;
    return trouble;
  };
  const carry = async (attempt: Attempt): Promise<RoomServiceReceipt> => {
    const trouble = troubleNow();
    if (trouble?.kind === 'fails')
      throw new Outage('the room cannot be reached');
    if (trouble?.kind === 'arrives late') await travel.wait(trouble.ms);
    await travel.turn();
    const receipt = await attempt();
    if (trouble?.kind === 'loses its answer')
      throw new Outage('the answer of the room was lost');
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
    expect: (trouble) => {
      state.trouble = trouble;
    },
    expected: () => state.trouble?.kind ?? null,
    calm: () => {
      state.trouble = null;
    },
  };
}
