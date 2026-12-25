import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  batchArguments,
  missingTestResults,
  testBatches,
} from './bun-test-batches';
import { jsonField, jsonRecordField } from './json-fields';
import type { PlannedTask } from './turbo-preflight';
import {
  BATCH_ENV,
  BATCH_ID,
  configureBatches,
  unitAssignments,
} from './unit-batch';
import { readPlanContext } from './verify-plan-shape';
import { assignedTests } from './verify-unit-batches';
import { repositoryWorkspace } from './workspace-model';

const plain = (directory: string) => ({ directory, command: 'bun test tests' });
const clock = plain('platform/std/clock-shared');
const equal = plain('platform/std/equal-shared');
const task = (directory: string): PlannedTask => ({
  taskId:
    present(repositoryWorkspace().byDir.get(directory), directory).name +
    '#test',
  hash: '1234567890abcdef',
  hit: false,
  source: null,
  dependencies: [],
});

test('one isolated Bun worker serves compatible packages with exact directory filters', () => {
  const groups = testBatches([
    clock,
    equal,
    plain('product/play/game-session-formal-harness'),
    { ...equal, command: 'bun test --preload custom tests' },
  ]);
  expect(groups).toHaveLength(3);
  expect(groups[0]).toEqual([clock, equal]);
  const split = testBatches([
    clock,
    equal,
    plain('platform/std/keyword-shared'),
    plain('platform/std/message-shared'),
    plain('platform/room/room-shared'),
  ]);
  expect(split.map((group) => group.length)).toEqual([4, 1]);
  expect(batchArguments([clock, equal], 'cases.xml')).toEqual([
    'test',
    '--isolate',
    '--reporter=junit',
    '--reporter-outfile=cases.xml',
    `./${clock.directory}/tests/`,
    `./${equal.directory}/tests/`,
  ]);
  expect(() =>
    batchArguments([clock, plain('../outside')], 'out.xml')
  ).toThrow();
});

test('batch membership retains every original task hash through the shard handoff', () => {
  const tasks = [task(clock.directory), task(equal.directory)];
  const { ids, slots } = unitAssignments(tasks);
  expect(ids.size).toBe(2);
  const env: NodeJS.ProcessEnv = {};
  const context = readPlanContext(
    JSON.stringify({
      unitBatches: slots,
      platformKey: 'key',
      secretsRange: 'range',
    })
  );
  expect(() =>
    readPlanContext(JSON.stringify({ ...context, unitBatches: [null] }))
  ).toThrow('Invalid Verify plan context');
  const names = configureBatches(context.unitBatches ?? [], env);
  expect(names).toEqual([BATCH_ID + '0']);
  expect(assignedTests(names, env)).toEqual(
    new Map(tasks.map((item) => [item.taskId, item.hash]))
  );
  expect(() => assignedTests(names, {})).toThrow();
  expect(() => assignedTests([...names, ...names], env)).toThrow('Duplicate');
});

test('cache hits, disabled caches, generated prerequisites and dependent tasks stay out of shared workers', () => {
  const base = task(equal.directory);
  for (const other of [
    { ...base, hit: true },
    { ...base, cacheable: false },
    { ...base, dependencies: ['example#build'] },
  ]) {
    expect(unitAssignments([task(clock.directory), other]).slots).toEqual([]);
  }
  expect(
    unitAssignments([
      task(clock.directory),
      base,
      { ...base, taskId: 'consumer#test:spec', dependencies: [base.taskId] },
    ]).slots
  ).toEqual([]);
});

test('every shared Turbo task hashes its own member list and test runtime inputs', () => {
  const config: unknown = JSON.parse(
    readFileSync(join(import.meta.dirname, '../turbo.json'), 'utf8')
  );
  const assignments = configureBatches(['a', 'b', 'c', 'd'], {});
  for (const [i, name] of assignments.entries()) {
    const definition = jsonRecordField(config, 'tasks')?.[
      name.slice(name.indexOf('#') + 1)
    ];
    expect(jsonField(definition, 'env')).toContain(BATCH_ENV + i);
    expect(jsonField(definition, 'inputs')).toContain(
      'scripts/bun-test-batches.ts'
    );
  }
});

test('shared Bun runs both packages in one PID, isolates globals and propagates failures', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'shared-bun-'));
  try {
    const report = join(cwd, 'results.xml');
    const packages = [clock, equal];
    const run = () =>
      Bun.spawnSync([process.execPath, ...batchArguments(packages, report)], {
        cwd,
      });
    for (const item of packages) {
      const dir = join(cwd, item.directory, 'tests');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'case.test.js'),
        `
    import {expect,test} from 'bun:test';
    test('fresh',async()=>{
     expect(globalThis.leaked).toBeUndefined();
     globalThis.leaked=true;
     await Bun.write(import.meta.dir+'/pid',String(process.pid));
    });
   `
      );
    }
    const result = run();
    expect(result.exitCode).toBe(0);
    expect(
      missingTestResults(packages, readFileSync(report, 'utf8'), cwd)
    ).toEqual([]);
    for (const item of packages)
      expect(readFileSync(join(cwd, item.directory, 'tests/pid'), 'utf8')).toBe(
        String(result.pid)
      );
    writeFileSync(
      join(cwd, equal.directory, 'tests/fail.test.js'),
      "import {test} from 'bun:test';test('fails',()=>{throw Error('fail')})"
    );
    const xml = readFileSync(report, 'utf8');
    expect(missingTestResults(packages, xml, cwd)).toEqual([
      equal.directory + '/tests/fail.test.js',
    ]);
    expect(missingTestResults(packages, '', cwd)).toHaveLength(3);
    expect(() =>
      missingTestResults(
        packages,
        '<testcase name="ignored"><skipped/></testcase>',
        cwd
      )
    ).toThrow('skipped');
    expect(run().exitCode).toBe(1);
    expect(() =>
      missingTestResults(packages, readFileSync(report, 'utf8'), cwd)
    ).toThrow('failed');
  } finally {
    removeTree(cwd);
  }
});

test('expensive DOM setup stays package-local and instrumented Solid retains its coverage denominator', () => {
  const directory = 'product/auth/auth-client';
  const command = jsonRecordField(
    JSON.parse(
      readFileSync(
        join(import.meta.dirname, '../../../..', directory, 'package.json'),
        'utf8'
      )
    ),
    'scripts'
  )?.['test'];
  if (typeof command !== 'string') throw new Error('Missing Solid test');
  const solid = [
    { directory, command },
    { directory: 'product/profile/profile-client', command },
  ];
  expect(testBatches(solid)).toHaveLength(1);
  expect(testBatches([...solid, clock, equal], true)).toHaveLength(3);
  expect(
    unitAssignments(solid.map((item) => task(item.directory))).slots
  ).toEqual([]);
});
