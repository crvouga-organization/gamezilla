import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import type { LanePlan, TargetGroup } from '../src/stint-plan';
import { planLanes } from '../src/stint-plan';

const GROUPS: readonly TargetGroup[] = [
  { name: 'turn-games', targets: 16 },
  { name: 'services', targets: 4 },
  { name: 'spaces', targets: 1 },
];

function groupsIn(shard: readonly LanePlan[] | undefined): readonly string[] {
  return (shard ?? []).map((lane) => lane.map(({ group }) => group).join('+'));
}

test('large groups get more lanes, on different runners', () => {
  const [first, second] = planLanes(GROUPS, { shards: 2, lanes: 4 });
  expect(groupsIn(first)).toEqual([
    'turn-games',
    'turn-games',
    'turn-games',
    'services',
  ]);
  expect(groupsIn(second)).toEqual([
    'turn-games',
    'turn-games',
    'services',
    'spaces',
  ]);
});

test('one lane explores everything, one group after the other', () => {
  expect(planLanes(GROUPS, { shards: 1, lanes: 1 })).toEqual([
    [
      [
        { group: 'turn-games', share: 4 / 7, rechecks: true },
        { group: 'services', share: 2 / 7, rechecks: true },
        { group: 'spaces', share: 1 / 7, rechecks: true },
      ],
    ],
  ]);
});

test('no group is ever left out, and each is rechecked once', () => {
  assertProperty(
    'every group is explored whatever the capacity',
    fc.property(
      fc.array(fc.integer({ min: 1, max: 30 }), {
        minLength: 1,
        maxLength: 12,
      }),
      fc.integer({ min: 1, max: 6 }),
      fc.integer({ min: 1, max: 5 }),
      (sizes, shards, lanes) => {
        const groups = sizes.map((targets, at) => ({
          name: `group-${String(at)}`,
          targets,
        }));
        const plan = planLanes(groups, { shards, lanes });
        const every = plan.flat();
        const stints = every.flat();
        expect(plan.map((shard) => shard.length)).toEqual(
          Array.from({ length: shards }, () => lanes)
        );
        expect(new Set(stints.map(({ group }) => group)).size).toBe(
          groups.length
        );
        expect(stints.filter(({ rechecks }) => rechecks)).toHaveLength(
          groups.length
        );
        for (const lane of every)
          expect(lane.reduce((time, { share }) => time + share, 0)).toBeCloseTo(
            1
          );
      }
    )
  );
});
