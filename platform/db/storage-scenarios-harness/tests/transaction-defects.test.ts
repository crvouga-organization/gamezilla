import { expect, test } from 'bun:test';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { TRANSACTION_TARGET } from '../src/transaction-target';
import { sweep, trace } from './store-faults';
import { ISOLATION_DEFECTS, TRANSACTION_DEFECTS } from './transaction-defects';

const search = { ...DEFECT_SEARCH, minimizingReplays: 12 };

knownDefectSuite(ISOLATION_DEFECTS, { ...search, batches: 1 });
knownDefectSuite(TRANSACTION_DEFECTS, search);

const deposit = (caller: number) => ({
  action: 'deposit',
  args: [{ caller, source: null, target: 'amber', amount: 4, how: 'plain' }],
});

test('commit faults wait for the matching commit, and a restart clears unused rules', async () => {
  const { timeline } = await trace(
    TRANSACTION_TARGET,
    'postgres',
    { action: 'commitAnswerIsLost', args: [1] },
    { action: 'commitIsRefused', args: [] },
    { action: 'readPlainly', args: [1] },
    deposit(0),
    deposit(1),
    { action: 'commitAnswerIsLost', args: [0] },
    { action: 'databaseRestarts', args: [] },
    deposit(0)
  );
  expect(
    timeline.map(({ sites }) =>
      sites?.['commitAnswerIsLost']
        ?.filter((site) => site.fired)
        .map((site) => site.args)
    )
  ).toEqual([[], [], [], [], [[1]], [], [], []]);
  expect(
    timeline.map(({ sites }) =>
      sites?.['commitIsRefused']?.some((site) => site.fired)
    )
  ).toEqual([false, false, false, true, false, false, false, false]);
});

test('only a live PostgreSQL connection can be broken', async () => {
  const cut = { action: 'connectionBreaks', args: [1] };
  const { timeline } = await trace(
    TRANSACTION_TARGET,
    'postgres',
    cut,
    deposit(1),
    cut,
    cut
  );
  expect(timeline.map(({ sites }) => sites?.['connectionBreaks'])).toEqual([
    [],
    [expect.objectContaining({ args: [1], placement: 'after' })],
    [expect.objectContaining({ args: [1], fired: true })],
    [],
  ]);
});

test.each(['postgres', 'postgres-pooler'] as const)(
  'every offered %s bank fault fires with the requested arguments',
  async (engine) => {
    expect(await sweep(TRANSACTION_TARGET, engine, deposit(1))).toEqual([
      'commitAnswerIsLost',
      'commitIsRefused',
      'connectionBreaks',
      'databaseRestarts',
      'duplicateDeposit',
      'sendAgain',
    ]);
  }
);

test('only the repeat that is actually sent fires, including inside together', async () => {
  const sent = { caller: 1, back: 0, how: 'plain' };
  const unused = { ...sent, back: 1 };
  const { timeline } = await trace(
    TRANSACTION_TARGET,
    'sqlite',
    deposit(0),
    { action: 'sendAgain', args: [unused] },
    {
      action: 'together',
      args: [
        [
          { action: 'sendAgain', args: [sent] },
          { action: 'readPlainly', args: [0] },
        ],
      ],
    }
  );
  expect(
    timeline.map(({ sites }) =>
      sites?.['sendAgain']
        ?.filter((site) => site.fired)
        .map((site) => site.args)
    )
  ).toEqual([[], [], [[sent]]]);
});

test('rearming a later acknowledgement loss leaves the refusal rule intact', async () => {
  const { timeline } = await trace(
    TRANSACTION_TARGET,
    'postgres',
    { action: 'commitIsRefused', args: [] },
    { action: 'commitAnswerIsLost', args: [0] },
    { action: 'commitAnswerIsLost', args: [1, 2] },
    deposit(0),
    deposit(1),
    deposit(1)
  );
  expect(timeline[3]?.sites?.['commitIsRefused']).toContainEqual(
    expect.objectContaining({ args: [], fired: true })
  );
  expect(
    timeline.map(({ sites }) =>
      sites?.['commitAnswerIsLost']
        ?.filter((site) => site.fired)
        .map((site) => site.args)
    )
  ).toEqual([[], [], [], [], [], [[1, 2]]]);
});
