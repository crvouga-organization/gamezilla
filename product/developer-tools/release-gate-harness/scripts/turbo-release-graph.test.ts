import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { parseChecked } from '@platform/workspace-cli-harness/checked-shape';
import { MAX_CONTRACT_PARTS } from '@platform/workspace-cli-harness/test-parts';
import { MAIN_VERIFY_TASKS } from '@platform/workspace-cli-harness/turbo-ci-run';
import {
  loadTasks,
  readText,
  SPEC_PART_TASKS,
  specPartIds,
} from './turbo-task-graph';
import { PACKAGE_SCRIPTS, PACKAGE_TURBO } from './turbo-task-shapes';

describe('turbo verify/deploy graph invariants', () => {
  test('package verify tasks hash every file in the package', () => {
    const tasks = loadTasks();
    for (const task of [
      'tc',
      'lint',
      'test',
      'test:contract',
      'test:contract:render',
      ...Array.from(
        { length: MAX_CONTRACT_PARTS },
        (_, index) => `test:contract:${String(index)}`
      ),
      ...SPEC_PART_TASKS.flatMap((task) => specPartIds(tasks, task)),
      'verify:worker-bundle',
    ]) {
      expect(tasks[task]?.inputs?.[0], task).toBe('$TURBO_DEFAULT$');
    }
  });

  test('every package lint task hashes the shared design-system rules and presets', () => {
    const sharedInputs = [
      '$TURBO_ROOT$/platform/build/workspace-cli-harness/scripts/design-vocabulary.ts',
      '$TURBO_ROOT$/platform/build/workspace-cli-harness/scripts/design-composition.ts',
      '$TURBO_ROOT$/platform/build/workspace-cli-harness/scripts/semantic-boundary.ts',
      '$TURBO_ROOT$/platform/build/workspace-cli-harness/scripts/semantic-operations.ts',
      '$TURBO_ROOT$/platform/ui/tailwind-shared/src/lint.css',
      '$TURBO_ROOT$/platform/ui/tailwind-shared/src/tailwind.css',
      '$TURBO_ROOT$/platform/ui/ui-client/src/theme.css',
      '$TURBO_ROOT$/platform/ui/ui-client/src/hosts.css',
    ];
    const tasks = loadTasks();
    const lintTasks = Object.entries(tasks).filter(
      ([name]) => name === 'lint' || name.endsWith('#lint')
    );

    expect(lintTasks.length).toBeGreaterThan(0);
    for (const [name, task] of lintTasks) {
      for (const input of sharedInputs) {
        expect(task.inputs, `${name} misses ${input}`).toContain(input);
      }
    }
  });
});

describe('turbo verify/deploy graph invariants', () => {
  test('infrastructure applies after install:cli (tofu, conftest)', () => {
    const deps =
      loadTasks()['@product/infra-server#apply:foundation']?.dependsOn;
    expect(deps).toContain('@platform/workspace-cli-harness#install:cli');
  });
});

describe('turbo verify/deploy graph invariants', () => {
  // regression: product-deploy-dist-race
  test('one application release goes live after its upload and the schema migration', () => {
    const tasks = loadTasks();
    expect(tasks['@apps/stack#release:upload']?.dependsOn).toEqual(['build']);
    expect(tasks['@apps/stack#release:prepare']?.dependsOn).toEqual([
      'release:upload',
    ]);
    expect(tasks['@apps/stack#release:data']?.dependsOn).toEqual([
      '@product/app-shell-server#migrate:schema',
      '@product/app-shell-server#migrate:packs',
      '@product/chess-puzzle-server#initialize:catalog',
      '@apps/api#publish:permission-policy',
      '@product/billing-server#billing:sync',
    ]);
    expect(tasks['@apps/stack#deploy']?.dependsOn).toEqual(['release:prepare']);
    expect(tasks['@apps/api#publish:permission-policy']?.dependsOn).toEqual([
      '@product/app-shell-server#migrate:schema',
    ]);
    expect(
      tasks['@product/app-shell-server#migrate:indexes']?.dependsOn
    ).toEqual(['migrate:schema']);
    expect(tasks['@apps/stack#release:data']?.dependsOn).not.toContain(
      '@product/app-shell-server#migrate:indexes'
    );
    expect(tasks['@product/app-shell-server#release:claim']).toEqual({
      cache: false,
    });

    expect(tasks['@product/app-shell-server#migrate:packs']?.dependsOn).toEqual(
      ['migrate:schema']
    );
    expect(tasks).not.toHaveProperty('//#deploy');
    expect(tasks).not.toHaveProperty('@apps/api#deploy');
    expect(
      tasks['@product/app-shell-server#migrate:schema']?.dependsOn
    ).toBeUndefined();
    expect(
      tasks['@product/infra-server#apply:edge']?.dependsOn
    ).toBeUndefined();
  });
});

// regression: product-code-task-exceeds-leaf-target
test('all three product code-test shards keep the same complete scope in the gate', () => {
  const scripts = parseChecked(
    PACKAGE_SCRIPTS,
    readText('apps/stack/package.json'),
    'apps/stack/package.json'
  );
  const first = present(scripts.scripts['test'], 'stack test script');
  expect(first).toContain('--shard=1/3');
  for (const part of [1, 2]) {
    const task = `test:unit:${part}`;
    const body = present(scripts.scripts[task], task);
    expect(body).toContain(`--shard=${part + 1}/3`);
    expect(body.replace(`--shard=${part + 1}/3`, '--shard=1/3')).toBe(first);
    expect(MAIN_VERIFY_TASKS).toContain(task);
  }
});

// regression: cold-variant-generation-inputs
test('cold feature variants wait for the generated modules their probes import', () => {
  const graph = parseChecked(
    PACKAGE_TURBO,
    readText('product/game-catalog/game-plugins-harness/turbo.json'),
    'product/game-catalog/game-plugins-harness/turbo.json'
  );
  const dependencies = graph.tasks['generate:feature-variants']?.dependsOn;
  expect(dependencies).toContain('//#task:sounds:generate');
  expect(dependencies).toContain('//#task:tokens:generate');
  expect(dependencies).toContain(
    '@platform/object-store-s3-server#generate:browser'
  );
  expect(dependencies).toContain(
    '@product/release-gate-harness#generate:identity'
  );
});
