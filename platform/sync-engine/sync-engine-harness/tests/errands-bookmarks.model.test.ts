import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  arbErrandSteps,
  type ErrandStep,
  runErrands,
} from '@platform/sync-engine-harness/errands-model';
import { FAULT_PROFILE_NAMES } from '@platform/sync-engine-harness/fault-profiles';
import fc from 'fast-check';

for (const profile of FAULT_PROFILE_NAMES) {
  test(`a list kept with a bookmark ends complete on every device under a ${profile} network`, async () => {
    await assertProperty(
      `bookmarked list == whole list: ${profile}`,
      fc.asyncProperty(
        fc.integer({ min: 1, max: 1_000_000 }),
        arbErrandSteps(),
        async (seed, steps) => {
          const { violations } = await runErrands({ profile, seed, steps });
          expect(violations).toEqual([]);
        }
      )
    );
  }, 600_000);
}

test('devices that stayed connected hold a bookmark once enough is settled', async () => {
  const steps: readonly ErrandStep[] = [
    { kind: 'run', device: 0, count: 5 },
    { kind: 'wait', ms: 60_000 },
  ];
  const { bookmarks, violations } = await runErrands({
    profile: 'reliable',
    seed: 7,
    steps,
  });
  expect(violations).toEqual([]);
  expect(bookmarks).not.toContain(null);
});

// regression: refused-write-kept-after-a-row-image-merged-while-pending
test('a refused change made after a restart is undone once the network heals', async () => {
  const steps: readonly ErrandStep[] = [
    { kind: 'run', device: 0, count: 3 },
    { kind: 'start', device: 0, errand: 0 },
    { kind: 'start', device: 0, errand: 0 },
    { kind: 'amend', device: 2, errand: 0 },
    { kind: 'restart', device: 1, errand: 0 },
    { kind: 'refused', device: 1, errand: 0 },
    { kind: 'offline', device: 0, errand: 0 },
    { kind: 'wait', ms: 22_969 },
  ];
  const { violations } = await runErrands({
    profile: 'offline',
    seed: 991_695,
    steps,
  });
  expect(violations).toEqual([]);
});
