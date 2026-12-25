import { test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import { DELIVERY_WINDOW } from '../src/delivery-window';
import {
  impairNetwork,
  LIVE_DELIVERY_TARGET,
} from '../src/live-network-system';

test('live session replicas converge after a bounded seeded window of delayed, lost, reordered, duplicate and held frames', async () => {
  await assertProperty(
    'live-session-network-convergence',
    fc.asyncProperty(
      fc.integer({ min: 1, max: 1_000_000 }),
      DELIVERY_WINDOW,
      async (seed, window) => {
        await using run = await LIVE_DELIVERY_TARGET.open({
          seed,
          fidelity: 'in-process',
          input: null,
          network: null,
          decisions: null,
        });
        await run.apply(impairNetwork, window);
      }
    )
  );
}, 60_000);
