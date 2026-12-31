import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { seeWhereItIs } from '../src/errands';
import { worldOf } from '../src/journey-world';
import { appTarget } from '../src/targets';
import { INNOCENT } from './app-defects';
import { brokenIn, lookWhenEveryStepWasPossible } from './defect-checks';

const TABLET_OPENS_THE_LINK_WHILE_THE_HOST_IS_AWAY: readonly ScenarioStep[] = [
  { action: 'signIn', args: ['carol', 'carol'] },
  { action: 'joinSpace', args: ['carol', 0] },
  { action: 'signIn', args: ['tablet', 'carol'] },
  { action: 'loseRoomConnection', args: ['alice'] },
  { action: 'elapse', args: [30_000] },
  { action: 'joinSpace', args: ['tablet', 0] },
];

async function afterTheLink(
  steps: readonly ScenarioStep[]
): Promise<{ readonly broken: string; readonly places: readonly string[] }> {
  const places: string[] = [];
  const target = appTarget({
    look: async (s) => {
      const { devices } = worldOf(s).model;
      for (const device of ['carol', 'tablet'] as const) {
        const { at, door } = devices[device];
        if (at !== null) places.push(`${device} is inside`);
        if (door !== null) places.push(`${device} is at the door`);
      }
      return lookWhenEveryStepWasPossible(s);
    },
  });
  const broken = await brokenIn(target, {
    ...INNOCENT.space,
    steps: [...TABLET_OPENS_THE_LINK_WHILE_THE_HOST_IS_AWAY, ...steps],
  });
  return { broken, places };
}

const HOST_RETURNS = { action: 'connectionRecovers', args: ['alice'] };
const TABLET_JOINS = { action: 'joinSpace', args: ['tablet', 0] };
const TABLET_LEAVES = { action: 'leaveSpace', args: ['tablet'] };
const TABLET_STEPS_OUT = { action: 'stepOutOfSpace', args: ['tablet'] };

// regression: space-door-counts-as-inside
test.each([
  ['is not in it', []],
  ['has no way to leave it', [TABLET_LEAVES]],
])(
  'a device at the door of a space %s, even when its person is inside',
  async (_what, steps) => {
    expect(await afterTheLink([HOST_RETURNS, ...steps])).toEqual({
      broken: 'nothing',
      places: ['carol is inside', 'tablet is at the door'],
    });
  }
);

test('a device that was in a space and is left at its door is reported', async () => {
  const target = appTarget({
    look: async (s) => {
      const world = worldOf(s);
      present(world.model.spaces[0], 'the space').openOn.add('tablet');
      await seeWhereItIs(s, world, 'tablet');
      return lookWhenEveryStepWasPossible(s);
    },
  });
  const steps = [...TABLET_OPENS_THE_LINK_WHILE_THE_HOST_IS_AWAY, HOST_RETURNS];
  expect(await brokenIn(target, { ...INNOCENT.space, steps })).toBe(
    'app.recovers-from-outages'
  );
});

test.each([
  ['join once the host is back', [HOST_RETURNS, TABLET_JOINS, TABLET_LEAVES]],
  ['leave while the host is away', [TABLET_LEAVES]],
])('a device at the door of a space may %s', async (_choice, steps) => {
  expect(await afterTheLink(steps)).toEqual({ broken: 'nothing', places: [] });
});

test('a device at the door of a space may step back to the lobby', async () => {
  expect(await afterTheLink([HOST_RETURNS, TABLET_STEPS_OUT])).toEqual({
    broken: 'nothing',
    places: ['carol is inside'],
  });
});
