import { test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { DELIVERY_WINDOW } from '@product/game-session-harness/delivery-window';
import fc from 'fast-check';
import { verifyRecovery } from './pong-network-checks';

test('Pong courts recover from seeded faulty delivery and a lost player or spectator connection', async () => {
  await assertProperty(
    'Pong adverse delivery',
    fc.asyncProperty(
      fc.integer({ min: 1, max: 1_000_000 }),
      DELIVERY_WINDOW,
      fc.constantFrom('alice' as const, 'bob' as const, 'carol' as const),
      verifyRecovery
    )
  );
}, 20_000);
