import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  arrayOf,
  isString,
  objectOf,
  optional,
  parseChecked,
  recordOf,
} from '@platform/workspace-cli-harness/checked-shape';
import { flattenVerifyAggregators } from '@platform/workspace-cli-harness/turbo-ci-run';
import {
  configFor,
  loadRootScripts,
  loadTasks,
  reachableFromVerify,
  readText,
  rootTaskCycles,
  SPEC_PART_TASKS,
  specPartIds,
  UNCACHED_VERIFY_TASKS,
  VERIFY_LEAVES,
} from './turbo-task-graph';

describe('turbo verify/deploy graph invariants', () => {
  test('root-task cycle detection catches a self-dependent aggregator', () => {
    expect(rootTaskCycles({ '//#health': { dependsOn: ['health'] } })).toEqual([
      ['//#health', '//#health'],
    ]);
    expect(
      rootTaskCycles({
        '//#a': { dependsOn: ['//#b'] },
        '//#b': { dependsOn: ['a'] },
      })
    ).toEqual([['//#a', '//#b', '//#a']]);
  });

  test('sharded Verify task list is exactly the verification surface', () => {
    // regression: chessboard-consumer-gate-graph
    // regression: verify-spec-part-order
    expect(flattenVerifyAggregators(['verify'])).toEqual(VERIFY_LEAVES);
    expect(
      Object.keys(loadTasks()).some(
        (task) =>
          task.startsWith('//#verify') ||
          task.startsWith('//#ci:') ||
          task.startsWith('//#lint:root')
      )
    ).toBe(false);
  });

  test('spec checks cover shared definitions and every local override', () => {
    const shared = 'test:spec:0';
    const local = '@a/b#test:spec:0';
    const tasks = { [shared]: {}, [local]: {}, '@a/b#test:spec:10': {} };
    expect(specPartIds(tasks, shared)).toEqual([shared, local]);
    expect(() => specPartIds(tasks, 'test:spec:1')).toThrow();
  });

  test('each spec part caches only its own report bucket', () => {
    const tasks = loadTasks();
    for (const [index, task] of SPEC_PART_TASKS.entries()) {
      for (const id of specPartIds(tasks, task)) {
        const definition = present(tasks[id], id);
        expect(definition.outputs, id).toEqual([
          `.cache/harness-report/part-${String(index)}/**`,
        ]);
        expect(definition.env, id).toContain('QUINT_REPLAY_TRACES');
      }
    }
  });
});

describe('turbo verify/deploy graph invariants', () => {
  test('all Verify tasks cache against current inputs, including fresh advisory evidence', () => {
    const tasks = loadTasks();
    const uncached = [...reachableFromVerify(tasks)].filter(
      (task) =>
        configFor(tasks, task)?.cache === false &&
        !Object.hasOwn(UNCACHED_VERIFY_TASKS, task)
    );
    expect(uncached).toEqual([]);
    expect(tasks['@platform/workspace-cli-harness#ci:audit']?.inputs).toContain(
      '$TURBO_ROOT$/.cache/verify-ci/audit.json'
    );
    expect(
      readText('platform/build/workspace-cli-harness/scripts/verify-plan.ts')
    ).toContain('captureAudit(ROOT)');
  });

  // regression: verify-tools-external-cache-inputs
  test('configuration readers invalidate on their literal external inputs', () => {
    const tools = parseChecked(
      objectOf({
        tasks: objectOf({ test: objectOf({ inputs: arrayOf(isString) }) }),
      }),
      readText('platform/build/workspace-cli-harness/turbo.json'),
      'platform/build/workspace-cli-harness/turbo.json'
    );
    for (const input of [
      '$TURBO_ROOT$/.github/**',
      '$TURBO_ROOT$/product/*/specs/**',
      '$TURBO_ROOT$/product/games/*/specs/**',
      '$TURBO_ROOT$/platform/*/specs/**',
      '$TURBO_ROOT$/apps/*/package.json',
      '$TURBO_ROOT$/{product/*/*,product/games/*/*}/turbo.json',
      '$TURBO_ROOT$/platform/*/*/turbo.json',
    ])
      expect(tools.tasks.test.inputs).toContain(input);
    expect(
      loadTasks()['@platform/workspace-cli-harness#verify:actionlint']?.inputs
    ).toContain('$TURBO_ROOT$/.github/actionlint.yaml');
  });
});

describe('turbo verify/deploy graph invariants', () => {
  // regression: verify-duration-metadata-cache-input
  // regression: ci-capacity-cache-ignores-inputs
  test('duration metadata invalidates capacity checks without invalidating product code', () => {
    const tools = parseChecked(
      objectOf({
        tasks: recordOf(objectOf({ inputs: optional(arrayOf(isString)) })),
      }),
      readText('platform/build/workspace-cli-harness/turbo.json'),
      'platform/build/workspace-cli-harness/turbo.json'
    );
    for (const task of ['src', 'tc'])
      expect(present(tools.tasks[task], task).inputs).toContain(
        '!scripts/verify-task-costs*.json'
      );
    expect(present(tools.tasks['lint'], 'lint').inputs).not.toContain(
      '!scripts/verify-task-costs*.json'
    );
    expect(present(tools.tasks['test'], 'test').inputs).not.toContain(
      '!scripts/verify-task-costs*.json'
    );
  });
});

describe('turbo verify/deploy graph invariants', () => {
  test('verifications run locally while health and release dispatch their workflows', () => {
    const scripts = loadRootScripts();
    const dispatch =
      'product/developer-tools/release-gate-harness/scripts/workflow-remote.ts';
    for (const retired of ['check', 'check-pr', 'check-nightly', 'check:local'])
      expect(scripts[retired]).toBeUndefined();
    for (const workflow of ['health', 'deploy']) {
      expect(scripts[workflow]).toBe(`turbo run //#task:${workflow} --`);
      expect(scripts[`task:${workflow}`]).toBe(
        `bun run ${dispatch} ${workflow}`
      );
      expect(loadTasks()[`//#task:${workflow}`]?.dependsOn).toBeUndefined();
    }
    expect(scripts).not.toHaveProperty('verify:remote');
  });

  test('verification flattens to its leaves', () => {
    expect(flattenVerifyAggregators(['verify'])).toEqual(VERIFY_LEAVES);
  });

  test('bun health runs only the per-package health task', () => {
    expect(flattenVerifyAggregators(['health'])).toEqual(['health']);
  });

  // regression: deploy-health-self-cycle
  test('root tasks form no dependency cycle', () => {
    expect(rootTaskCycles(loadTasks())).toEqual([]);
  });

  test('health probes live resources: never cached, never releasing anything', () => {
    for (const name of ['health', '@apps/stack#health:release']) {
      const health = loadTasks()[name];
      expect(health?.cache, name).toBe(false);
      expect(health?.dependsOn, name).toBeUndefined();
    }
  });
});
