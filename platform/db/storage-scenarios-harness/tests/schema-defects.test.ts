import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { RECONCILE_TARGET } from '@platform/db-schema-harness/reconcile-world';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { SCHEMA_TARGET } from '../src/schema-target';
import { RECONCILE_DEFECTS } from './reconcile-defects';
import { SCHEMA_DEFECTS } from './schema-defects';
import { sweep, trace } from './store-faults';

knownDefectSuite([...SCHEMA_DEFECTS, ...RECONCILE_DEFECTS], {
  ...DEFECT_SEARCH,
  minimizingReplays: 12,
});

const mutations = [{ kind: 'addIndex', table: 0, column: 0 }];
const postgres = { engine: 'postgres', mutations };
const sqlite = { engine: 'sqlite', mutations };
const start = { action: 'serverStarts', args: [1, 1] };

test.each(['postgres', 'sqlite'])(
  '%s remembers the interrupted upgrade across an older fault and a successful read',
  async (engine) => {
    const { scenario } = await trace(
      RECONCILE_TARGET,
      { engine, mutations: [...mutations, { kind: 'addTable', unique: true }] },
      { action: 'reconcile', args: [0, { kind: 'none' }] },
      { action: 'deploy', args: [0] },
      { action: 'write', args: [0] },
      { action: 'dropReconcileConnection', args: [1, 1] },
      { action: 'failReconcileStatement', args: [0, 1] },
      { action: 'read', args: [0] }
    );
    const messages = [];
    for (const { faulty, breaks } of RECONCILE_DEFECTS) {
      const broken = await replayScenario(
        faulty,
        { ...scenario, target: faulty.id },
        null
      );
      expect(broken.failure).toMatchObject({
        phase: 'settle',
        kind: 'invariant',
        invariant: breaks,
        errorName: 'BrokenContract',
      });
      messages.push(broken.failure?.message);
    }
    expect(messages).toEqual([
      expect.stringContaining(`${engine} v1: missing valid index on w.body`),
      expect.stringContaining(`${engine} v1: acknowledged row row-0 vanished`),
    ]);
  }
);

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

const BACKFILLED = [
  { kind: 'addColumn', table: 0, type: 'integer', backfilled: true },
];

const firstStart = { action: 'serverStarts', args: [0, 0] };

const scenarioOf = (target: string, steps: ScenarioStep[]) => ({
  target,
  fidelity: 'in-process' as const,
  input: { engine: 'postgres', mutations: BACKFILLED },
  seed: 38,
  decisions: null,
  network: null,
  steps,
});

test('only a version that started answers for the errors of its writes', async () => {
  const { observed } = await trace(
    SCHEMA_TARGET,
    { engine: 'postgres', mutations: BACKFILLED },
    firstStart,
    { action: 'write', args: [0, 1] }
  );
  expect(observed).toMatchObject({ completed: 1, failed: 1 });

  const { faulty } = present(
    SCHEMA_DEFECTS.find(({ name }) => name === 'demands-its-columns'),
    'demands-its-columns'
  );
  const broken = await replayScenario(
    faulty,
    scenarioOf(faulty.id, [
      firstStart,
      start,
      { action: 'write', args: [0, 0] },
    ]),
    null
  );
  expect(broken.failure).toMatchObject({
    kind: 'invariant',
    invariant: 'schema.live-versions-keep-working',
    message: expect.stringContaining('version 0 is live and got 23502'),
  });
});
