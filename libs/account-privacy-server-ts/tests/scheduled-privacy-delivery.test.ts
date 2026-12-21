import { expect, test } from 'bun:test';
import { registerPrivacyConsumers } from '@libs/account-privacy-server-ts/privacy-consumers';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';

const roomsNotUsed = async (): Promise<never> => {
  throw new Error('this test never reaches a room');
};

const NO_ROOMS: RoomServicePort = {
  read: roomsNotUsed,
  hasAuthority: roomsNotUsed,
  setAvailability: roomsNotUsed,
  send: roomsNotUsed,
  disconnect: roomsNotUsed,
  sendAndDisconnect: roomsNotUsed,
  eraseIdentity: roomsNotUsed,
};

function deliveryOf(registry: OutboxConsumerRegistry, id: string) {
  return registry.get(id)?.delivery;
}

test('a privacy deadline and a prepared export are scheduled work', () => {
  const registry = new OutboxConsumerRegistry();
  registerPrivacyConsumers(registry, [], NO_ROOMS);

  expect(deliveryOf(registry, 'profile-privacy-request-due')).toBe(
    'background'
  );
  expect(deliveryOf(registry, 'profile-prepare-export')).toBe('background');
  expect(deliveryOf(registry, 'profile-expire-export')).toBe('background');
  expect(deliveryOf(registry, 'profile-erase-account')).toBe('background');
  expect(deliveryOf(registry, 'profile-withdrawal-status')).toBeUndefined();
  expect(deliveryOf(registry, 'profile-withdraw-account')).toBeUndefined();
});
