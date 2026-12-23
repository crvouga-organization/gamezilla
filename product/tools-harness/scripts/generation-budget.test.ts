import { expect, test } from 'bun:test';
import { readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  addPackageScripts,
  dry,
  fixture,
  rootTaskField,
} from './turbo-cache-key-fixture';
import { readTurboTasks } from './turbo-config';
import { writeGenerated } from './write-generated';

test('unchanged generated text and images cost zero writes, missing files are rebuilt', () => {
  const root = fixture();
  try {
    const path = join(root, 'nested/output');
    expect(writeGenerated(path, 'fixture')).toBe(true);
    const before = statSync(path, { bigint: true }).ctimeNs;
    expect(writeGenerated(path, 'fixture')).toBe(false);
    expect(writeGenerated(path, Buffer.from('fixture'))).toBe(false);
    expect(statSync(path, { bigint: true }).ctimeNs).toBe(before);
    const bytes = Buffer.from([0, 255]);
    expect(writeGenerated(path, bytes)).toBe(true);
    unlinkSync(path);
    expect(writeGenerated(path, bytes)).toBe(true);
    expect(readFileSync(path)).toEqual(bytes);
  } finally {
    removeTree(root);
  }
});

test('the infra map keys generated rules through their producer', () => {
  const map =
    readTurboTasks()['@product/infra-report-shared#generate:infra-map'];
  expect(map?.dependsOn).toContain(
    '@product/observability-server#generate:slo'
  );
  expect(map?.inputs).toContain(
    '!$TURBO_ROOT$/product/infra-shared/tofu/modules/observability-views/alert-rules.generated.json'
  );
});

test('spec root input sets budget zero unrelated misses and one direct miss per edit', () => {
  const root = fixture();
  try {
    const names = ['catalog', 'inputs'];
    addPackageScripts(root, { catalog: 'echo catalog', inputs: 'echo inputs' });
    const tasks = Object.fromEntries(
      names.map((name) => [
        name,
        {
          inputs: rootTaskField(`//#task:spec:${name}`, 'inputs'),
          outputs: rootTaskField(`//#task:spec:${name}`, 'outputs'),
        },
      ])
    );
    writeFileSync(join(root, 'turbo.json'), JSON.stringify({ tasks }));
    const hashes = () =>
      new Map(
        dry(root, names, { TURBO_CACHE_DIR: join(root, '.turbo/cache') }).map(
          (task) => [task.taskId, task.hash]
        )
      );
    let previous = hashes();
    expect(previous.size).toBe(2);
    function edit(path: string, expected: string[]) {
      writeGenerated(join(root, path), 'changed');
      const next = hashes();
      expect(
        [...next.keys()].filter(
          (name) => previous.get(name) !== next.get(name)
        ),
        path
      ).toEqual(expected);
      previous = next;
    }
    edit('README.md', []);
    edit('product/demo/src/sample.steps.ts', ['catalog']);
    edit('product/tools-harness/scripts/step-registration-globs.ts', [
      'catalog',
    ]);
    edit('product/demo/tests/quint/replays.json', ['inputs']);
    edit('platform/vite-workspace-resolver-server/src/offline-worker.js', [
      'inputs',
    ]);
    edit('product/app-harness/scripts/plan-json-guards.ts', ['inputs']);
  } finally {
    removeTree(root);
  }
}, 15000);
