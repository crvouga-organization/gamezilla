import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import { injectFrame, sendingClients } from './connection-faults';
import type { RoomHarness } from './harness';
import type { MalformedMessageInjectKind } from './malformed-messages';
import {
  buildMalformedMessageRaw,
  MALFORMED_MESSAGE_INJECT_KINDS,
} from './malformed-messages';
import { clock, connected } from './observations';

type HostileFrame = {
  readonly clientId: string;
  readonly kind: MalformedMessageInjectKind;
};

const SENT_BY_CLIENTS = MALFORMED_MESSAGE_INJECT_KINDS.filter(
  (kind) => buildMalformedMessageRaw(kind, 0).direction === 'toServer'
);

export function hostileFrames(room: RoomHarness) {
  return sendingClients(room).flatMap((clientId) =>
    SENT_BY_CLIENTS.map((kind) => [{ clientId, kind }])
  );
}

export const hostileClient = defineAction<RoomHarness, [HostileFrame]>({
  name: 'hostileClient',
  enabled: (room) => connected(room).length > 0,
  weight: 1,
  sample: (room) =>
    gen(
      fc.record({
        clientId: fc.constantFrom(...connected(room)),
        kind: fc.constantFrom(...SENT_BY_CLIENTS),
      })
    ),
  act: (room, frame) => {
    const { clientId, kind } = frame;
    const client = room.clients.get(clientId);
    if (!client?.isConnected()) return;
    const { raw } = buildMalformedMessageRaw(kind, clock(room));
    injectFrame(room, 'hostileClient', frame, () => client.injectToServer(raw));
  },
});
