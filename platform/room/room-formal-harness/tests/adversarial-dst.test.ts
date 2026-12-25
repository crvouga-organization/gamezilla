import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  actionArbitrary,
  apply,
} from '@platform/room-formal-harness/adversarial-actions';
import { checkWorld } from '@platform/room-formal-harness/adversarial-invariants';
import { AdversarialWorld } from '@platform/room-formal-harness/adversarial-world';
import fc from 'fast-check';

test('production room code holds every invariant under adversarial schedules', async () => {
  await assertProperty(
    'adversarial room schedules',
    fc.asyncProperty(
      fc.array(actionArbitrary, { minLength: 8, maxLength: 60 }),
      async (actions) => {
        const world = await AdversarialWorld.open();
        for (const [step, action] of actions.entries()) {
          const refusal = await apply(world, action);
          const violation =
            refusal === null
              ? await checkWorld(world)
              : { invariant: 'AuthorityByConstruction', detail: refusal };
          if (violation !== null)
            throw new Error(
              `step ${String(step)} ${JSON.stringify(action)} violated ${violation.invariant}: ${violation.detail}`
            );
        }
        world.server.dispose();
      }
    ),
    { numRuns: 400 }
  );
  expect(true).toBe(true);
}, 120_000);
