import { expect, test } from 'bun:test';
import { TallyChanged } from '@pkgs/room-root-harness-ts/game-room';
import type { RoomHarness } from '@pkgs/room-root-harness-ts/harness';
import { connected } from '@pkgs/room-root-harness-ts/observations';
import {
  addClient,
  connect,
  crash,
  disconnect,
  injectFromServer,
  restart,
} from '@pkgs/room-root-harness-ts/room-actions';
import { ROOM_TARGET } from '@pkgs/room-root-harness-ts/system';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@pkgs/room-root-shared-ts/wire';

import { TWO_PHONES } from './two-phones';

const ONE_MESSAGE_LOST = {
  schedule: { rest: 'first', picks: [] },
  network: {
    rest: 'reliable',
    picks: [{ link: 'room:server>room:client:c0', nth: 1, deliveries: [] }],
  },
} as const;

const QUIET_MOMENTS = 6;

function messagesLostBy(room: RoomHarness, clientId: string): number {
  return room.session.network.lostSinceRegistered(`room:client:${clientId}`);
}

test('a crashed phone is not mistaken for one that shows an old room', async () => {
  await using s = await ROOM_TARGET.open(TWO_PHONES);
  await s.apply(crash, 'c1');
  for (let moment = 0; moment < QUIET_MOMENTS; moment++) await s.advanceTime(1);
  expect(await s.read(connected)).toEqual(['c0']);
});

test('a phone that silently lost a message is judged again once it reconnects', async () => {
  await using s = await ROOM_TARGET.open({
    ...TWO_PHONES,
    decisions: ONE_MESSAGE_LOST,
  });
  await s.apply(restart, 'c1');
  await s.apply(addClient, { id: 'late' });
  expect(await s.read(messagesLostBy, 'c0')).toBe(1);
  await s.apply(disconnect, 'c0');
  await s.apply(connect, 'c0');
  expect(await s.read(messagesLostBy, 'c0')).toBe(0);
});

test('a phone that shows another room on a healthy connection is reported', async () => {
  const showsAnotherRoom = async (): Promise<void> => {
    await using s = await ROOM_TARGET.open(TWO_PHONES);
    const seq =
      1 + (await s.read(({ kit }) => kit.storage.getLastSeq(kit.topic)));
    await s.apply(injectFromServer, {
      clientId: 'c0',
      raw: {
        v: WIRE_VERSION,
        kind: ROOM_WIRE_KIND.committed,
        entries: [{ seq, event: TallyChanged({ by: 41 }) }],
      },
    });
    for (let moment = 0; moment < QUIET_MOMENTS; moment++)
      await s.advanceTime(1);
  };
  await expect(showsAnotherRoom()).rejects.toThrow('quiet but diverged');
});
