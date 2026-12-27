import { expect, test } from 'bun:test';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { SCHEMA_TARGET } from '../src/schema-target';
import { SCHEMA_DEFECTS } from './schema-defects';
import { sweep, trace } from './store-faults';

knownDefectSuite(SCHEMA_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 12 });

const mutations = [{ kind: 'addIndex', table: 0, column: 0 }];
const postgres = { engine: 'postgres', mutations };
const sqlite = { engine: 'sqlite', mutations };
const start = { action: 'serverStarts', args: [1, 1] };

test('schema starts offer exactly the faults each engine can replay', async () => {
  expect(await sweep(SCHEMA_TARGET, postgres, start)).toEqual([
    'commitAnswerIsLost',
    'databaseRestarts',
    'indexBuildIsInterrupted',
    'serverCrashes',
  ]);
  expect(await sweep(SCHEMA_TARGET, sqlite, start)).toEqual([
    'databaseRestarts',
    'serverCrashes',
  ]);
}, 30_000);

test('a build interruption and a lost commit wait for distinct boundaries', async () => {
  const { timeline, observed } = await trace(
    SCHEMA_TARGET,
    postgres,
    { action: 'indexBuildIsInterrupted', args: [] },
    { action: 'commitAnswerIsLost', args: [2] },
    start,
    { action: 'serverStarts', args: [2, 1] },
    start
  );
  expect(observed).toMatchObject({ failed: 1, unclear: 1, completed: 1 });
  const hits = (name: string) =>
    timeline.map(({ sites }) =>
      sites?.[name]?.filter(({ fired }) => fired).map(({ args }) => args)
    );
  expect(hits('indexBuildIsInterrupted')).toEqual([[], [], [[]], [], []]);
  expect(hits('commitAnswerIsLost')).toEqual([[], [], [], [[2]], []]);
});

test('SQLite reports the original crash arguments across steps', async () => {
  const base = await trace(SCHEMA_TARGET, sqlite, start);
  const count = Number(base.timeline[0]?.sites?.['serverCrashes']?.length);
  expect(count).toBeGreaterThan(0);
  const { timeline, observed } = await trace(
    SCHEMA_TARGET,
    sqlite,
    { action: 'serverCrashes', args: [2, count] },
    start,
    { action: 'read', args: [0, 1] }
  );
  expect(observed).toMatchObject({ failed: 1, completed: 1 });
  expect(timeline.map(({ sites }) => sites?.['serverCrashes'])).toMatchObject([
    [],
    [],
    [{ args: [2, count], fired: true }],
  ]);
});
