import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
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
  act: (room, { clientId, kind }) => {
    const { raw } = buildMalformedMessageRaw(kind, clock(room));
    room.clients.get(clientId)?.injectToServer(raw);
  },
});
