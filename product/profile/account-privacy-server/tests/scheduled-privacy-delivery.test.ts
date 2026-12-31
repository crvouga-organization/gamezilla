import { expect, test } from 'bun:test';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { registerPrivacyConsumers } from '@product/account-privacy-server/privacy-consumers';
import { NO_ROOMS } from './privacy-request.fixture';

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
