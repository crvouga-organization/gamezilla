import { expect, test } from 'bun:test';
import {
  localRoomPeers,
  roomAuthority,
} from '@libs/infra-shared-ts/room-authority';

test('a live match can read its source from the same node as the space socket', () => {
  const peers = localRoomPeers('3071,3072,3073');
  const backends = peers.map((origin) => ({ origin }));
  const owners = new Set<string>();
  for (let index = 0; index < 128; index++) {
    const topic = 'space:' + String(index);
    const owner = roomAuthority(peers, topic);
    expect(owner).toBe(roomAuthority(backends, topic).origin);
    owners.add(owner);
  }
  expect(owners.size).toBe(3);
});

test('the private room service only targets local peer ports', () => {
  expect(localRoomPeers('3000')).toEqual(['http://127.0.0.1:3000']);
  expect(() =>
    roomAuthority(localRoomPeers(undefined), 'space:test')
  ).toThrow();
  for (const bad of [
    '0',
    '65536',
    '12.4',
    '3000,',
    '3000@elsewhere',
    'other:80',
  ])
    expect(() => localRoomPeers(bad)).toThrow();
});
