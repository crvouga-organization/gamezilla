import { expect, test } from 'bun:test';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { OUTBOX_TARGET } from '../src/outbox-target';
import { OUTBOX_DEFECTS } from './outbox-defects';
import { sweep, trace } from './store-faults';

knownDefectSuite(OUTBOX_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 12 });

const order = { action: 'placeOrder', args: [1, 'plain', 'commit'] };
const round = { action: 'runRound', args: [0] };

test('a worker only stalls once it has a delivery to hold', async () => {
  const stall = { action: 'workerStandsStill', args: [0, 'finished'] };
  const { timeline } = await trace(
    OUTBOX_TARGET,
    'sqlite',
    { action: 'placeOrder', args: [0, 'late', 'commit'] },
    stall,
    order,
    stall
  );
  expect(timeline[0]?.sites?.['workerStandsStill']).toEqual([]);
  expect(
    timeline[2]?.sites?.['workerStandsStill']?.map(({ args }) => args)
  ).toEqual([
    [0, 'begun'],
    [0, 'finished'],
    [1, 'begun'],
    [1, 'finished'],
  ]);
  expect(
    timeline.map(({ sites }) =>
      sites?.['workerStandsStill']
        ?.filter((site) => site.fired)
        .map((site) => site.args)
    )
  ).toEqual([[], [], [], [[0, 'finished']]]);
});

test('each PostgreSQL outbox injection reaches its boundary', async () => {
  expect(await sweep(OUTBOX_TARGET, 'postgres', order, round)).toEqual([
    'commitAnswerIsLost',
    'commitIsRefused',
    'connectionBreaks',
    'databaseRestarts',
    'sendAgain',
    'workerStandsStill',
  ]);
});

test('the worker can lose a later commit answer during one delivery round', async () => {
  const { timeline } = await trace(OUTBOX_TARGET, 'postgres', order, round);
  expect(
    timeline[1]?.sites?.['commitAnswerIsLost']?.map((site) => site.args)
  ).toEqual([[0], [0, 2], [0, 3]]);
  expect(
    timeline[1]?.sites?.['commitIsRefused']?.map((site) => site.args)
  ).toEqual([[], [2], [3]]);
});
