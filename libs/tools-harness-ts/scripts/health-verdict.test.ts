import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { arrayOf, checked, isString } from './checked-shape';
import { readYamlFixture, valueAt } from './yaml-fixture';

const workflow = readYamlFixture(
  join(import.meta.dirname, '../../../.github/workflows/health.yml')
);
const needs = checked(
  arrayOf(isString),
  valueAt(workflow, 'jobs', 'health-verdict', 'needs'),
  'Health dependencies'
);
const green = Object.fromEntries(
  needs.map((name) => [name, { result: 'success' }])
);

function report(scope: string, results: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'health-verdict-'));
  try {
    const calls = join(dir, 'calls');
    const output = join(dir, 'output');
    writeFileSync(calls, '');
    writeFileSync(output, '');
    writeFileSync(
      join(dir, 'gh'),
      `#!/bin/sh
echo "$1 $2" >> "$CALLS"
if [ "$2" = list ]; then echo '[{"number":42,"title":"Health is failing on main","body":"incident"}]'; fi
`,
      { mode: 0o755 }
    );
    const result = spawnSync(
      'bun',
      [join(import.meta.dirname, 'ci-workflow-alert.ts')],
      {
        encoding: 'utf8',
        env: {
          GITHUB_REF: 'refs/heads/main',
          GITHUB_REPOSITORY: 'o/r',
          GITHUB_OUTPUT: output,
          CI_WORKFLOW: 'Health',
          HEALTH_SCOPE: scope,
          NEEDS: JSON.stringify(results),
          PATH: `${dir}:${process.env['PATH']}`,
          CALLS: calls,
        },
      }
    );
    return {
      status: result.status,
      calls: readFileSync(calls, 'utf8'),
      output: readFileSync(output, 'utf8'),
    };
  } finally {
    removeTree(dir);
  }
}

test('only complete production Health can clear an existing incident', () => {
  expect(report('full', green)).toEqual({
    status: 0,
    calls: 'issue list\nissue close\n',
    output: 'passed=true\n',
  });
  for (const [scope, results] of [
    ['diagnostic', green],
    ['deferred', { ...green, 'health-prd': { result: 'skipped' } }],
  ] as const) {
    expect(report(scope, results)).toEqual({
      status: 0,
      calls: '',
      output: '',
    });
  }
});

test('incomplete evidence never clears an incident or emits success', () => {
  for (const results of [
    {},
    ...needs.map((job) => ({ ...green, [job]: { result: 'skipped' } })),
  ]) {
    const result = report('full', results);
    expect(result.status).not.toBe(0);
    expect(result.calls).not.toContain('issue close');
    expect(result.output).not.toContain('passed=true');
  }
  expect(report('', green).status).not.toBe(0);
});

test('failures still reach the existing incident on limited runs', () => {
  for (const scope of ['diagnostic', 'deferred', 'full']) {
    expect(
      report(scope, { ...green, 'health-objectives': { result: 'failure' } })
    ).toEqual({
      status: 0,
      calls: 'issue list\nissue edit\n',
      output: 'passed=false\n',
    });
  }
});
