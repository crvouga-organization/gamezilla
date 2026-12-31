import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { ClientTransport } from '@platform/room-shared/transport';
import { assertRoomModuleName } from '@platform/room-shared/types';
import { SpaceRoomFactory } from '@product/spaces-client/create-space-room';
import { spaceSeatMemberIds } from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';

const neverConnected: ClientTransport = {
  isConnected: false,
  connect: () => {},
  sendJson: () => {},
  subscribe: () => () => {},
  onHandlers: () => () => {},
  destroy: () => {},
};

async function seatedBeforeConnecting(hostsSpace: boolean) {
  const time = createHarnessClock();
  let ids = 0;
  const room = await new SpaceRoomFactory(
    time.clock,
    time.timers,
    () => `id-${String(++ids)}`
  ).create({
    spaceId: 'space',
    module: createSpaceModule(assertRoomModuleName('space'), [], {
      now: time.clock.now,
      random: () => 0,
      authority: false,
    }),
    kv: new KvImplInMemory(),
    myId: 'alice',
    hostsSpace,
    transport: neverConnected,
    clientId: () => 'phone',
  });
  const seated = spaceSeatMemberIds(room.state.read());
  room.close();
  return seated;
}

// regression: bot-result-says-player-left-before-connecting
test('the host of a space sits in it on their own device before it ever connects', async () => {
  expect(await seatedBeforeConnecting(true)).toEqual(['alice']);
});

test('a visitor is not seated until the space says so', async () => {
  expect(await seatedBeforeConnecting(false)).toEqual([]);
});
