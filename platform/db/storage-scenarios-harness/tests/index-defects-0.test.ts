import { expect, test } from 'bun:test';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { INDEX_TARGET } from '../src/index-target';
import { INDEX_DEFECTS } from './index-defects';
import { sweep, trace } from './store-faults';

knownDefectSuite(
  INDEX_DEFECTS.filter((_, index) => index % 2 === 0),
  { ...DEFECT_SEARCH, minimizingReplays: 12 }
);

const indexes = { mostBuilds: 3, isBuilt: false };
const reconcile = { action: 'reconcile', args: [1] };

test('index reconciliation can replay every wire cut, build and restart', async () => {
  const base = await trace(INDEX_TARGET, indexes, reconcile);
  const sites = base.timeline[0]?.sites;
  expect(sites?.['indexBuildIsInterrupted']?.map(({ args }) => args)).toEqual([
    [],
    [2],
    [3],
  ]);
  expect(sites?.['serverCrashes']?.[0]?.args).toEqual([1, 0]);
  const actions = await sweep(INDEX_TARGET, indexes, reconcile);
  expect(actions).toEqual([
    'databaseRestarts',
    'indexBuildIsInterrupted',
    'serverCrashes',
  ]);
}, 30_000);

test('unused index rules and a clean disconnect never count as crashes', async () => {
  const input = { ...indexes, isBuilt: true };
  const base = await trace(INDEX_TARGET, input, reconcile);
  const bursts = base.timeline[0]?.sites?.['serverCrashes']?.length;
  expect(bursts).toBeGreaterThan(0);
  const { timeline, observed } = await trace(
    INDEX_TARGET,
    input,
    { action: 'indexBuildIsInterrupted', args: [] },
    { action: 'serverCrashes', args: [1, Number(bursts)] },
    reconcile
  );
  expect(observed).toMatchObject({ failed: 0 });
  for (const { sites } of timeline) {
    expect(sites?.['serverCrashes']).toEqual([]);
    expect(sites?.['indexBuildIsInterrupted']).toEqual([]);
  }
});

test('only the selected server and the selected build consume their faults', async () => {
  const { timeline } = await trace(
    INDEX_TARGET,
    indexes,
    { action: 'serverCrashes', args: [0, 1] },
    { action: 'indexBuildIsInterrupted', args: [2] },
    reconcile,
    { action: 'reconcile', args: [0] }
  );
  const hits = timeline.map(({ sites }) =>
    Object.values(sites ?? {})
      .flat()
      .filter(({ fired }) => fired)
      .map(({ args }) => args)
  );
  expect(hits).toEqual([[], [], [[2]], [[0, 1]]]);
});

test('a restart clears pre-step build rules before concurrent reconciliation', async () => {
  const { timeline, observed } = await trace(
    INDEX_TARGET,
    indexes,
    { action: 'indexBuildIsInterrupted', args: [] },
    {
      action: 'together',
      args: [[{ action: 'databaseRestarts', args: [] }, reconcile]],
    }
  );
  expect(observed).toMatchObject({ clean: 1 });
  const sites = timeline[1]?.sites;
  expect(sites?.['indexBuildIsInterrupted']).toEqual([]);
  expect(
    sites?.['databaseRestarts']?.filter(({ fired }) => fired)
  ).toMatchObject([{ args: [] }]);
});
