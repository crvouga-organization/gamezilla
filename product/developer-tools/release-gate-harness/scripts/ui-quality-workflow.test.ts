import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { jsonString } from '@platform/workspace-cli-harness/json-fields';
import {
  isFixtureRecord,
  readYamlFixture,
  valueAt,
} from '@platform/workspace-cli-harness/yaml-fixture';

const WORKFLOWS = join(import.meta.dirname, '../../../../.github/workflows');
const REPO = join(import.meta.dirname, '../../../..');
const VERIFY_STEP =
  'Verify all stories for ${{ github.event_name }} at ${{ github.sha }}';
const SHARDS_IN =
  'cd product/developer-tools/ui-quality-harness/.cache/uiclip/shards-in';

function verifyScript(): string {
  const ui = readYamlFixture(join(WORKFLOWS, 'ui-quality.yml'));
  const steps = valueAt(ui, 'jobs', 'ui-quality-report', 'steps');
  const proof = Array.isArray(steps)
    ? steps.filter(isFixtureRecord).find((step) => step['name'] === VERIFY_STEP)
    : undefined;
  if (!proof) throw new Error('Missing check of UI audit scope');
  const body = jsonString(proof['run']);
  if (!body) throw new Error('Missing UI story verification script');
  return body;
}

function writeShardLayouts(root: string) {
  const nested = join(root, 'nested');
  const flat = join(root, 'flat');
  mkdirSync(join(nested, 'ui-quality-shard-11-1-1'), { recursive: true });
  mkdirSync(flat, { recursive: true });
  writeFileSync(
    join(nested, 'ui-quality-shard-11-1-1', 'shard-1.json'),
    '{}\n'
  );
  writeFileSync(join(flat, 'shard-1.json'), '{}\n');
  return { nested, flat };
}

function runVerify(body: string, dir: string, sha: string) {
  return spawnSync(
    'bash',
    [
      '--noprofile',
      '--norc',
      '-eo',
      'pipefail',
      '-c',
      body.replace(SHARDS_IN, `cd ${JSON.stringify(dir)}`),
    ],
    {
      cwd: REPO,
      encoding: 'utf8',
      env: {
        ...process.env,
        EXPECTED: '[1]',
        GITHUB_RUN_ATTEMPT: '1',
        GITHUB_RUN_ID: '11',
        GITHUB_SHA: sha,
        SCENARIOS: '1',
        UICLIP_PATTERN: '',
        UICLIP_SCOPE: 'all',
      },
    }
  );
}

test('the UI report accepts a flattened single-shard artifact download', () => {
  const body = verifyScript();
  mkdirSync(join(REPO, '.cache'), { recursive: true });
  const root = mkdtempSync(join(REPO, '.cache', 'ui-quality-shards-'));
  const layouts = writeShardLayouts(root);
  const head = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: REPO,
    encoding: 'utf8',
  });
  expect(head.status).toBe(0);
  try {
    expect(runVerify(body, layouts.nested, head.stdout.trim()).status).toBe(0);
    expect(runVerify(body, layouts.flat, head.stdout.trim()).status).toBe(0);
  } finally {
    removeTree(root);
  }
});

function uiScopeScript(): string {
  const ui = readYamlFixture(join(WORKFLOWS, 'ui-quality.yml'));
  expect(valueAt(ui, 'on', 'pull_request', 'paths')).toBeUndefined();
  expect(valueAt(ui, 'concurrency', 'group')).toContain(
    'github.event.merge_group.head_sha'
  );
  const steps = valueAt(ui, 'jobs', 'ui-quality-prepare', 'steps');
  const scope = Array.isArray(steps)
    ? steps.filter(isFixtureRecord).find((step) => step['id'] === 'scope')
    : undefined;
  expect(scope?.['if']).toBe(
    "github.event_name == 'pull_request' || github.event_name == 'merge_group'"
  );
  expect(valueAt(scope, 'env', 'GROUP_BASE')).toBe(
    '${{ github.event.merge_group.base_sha }}'
  );
  expect(valueAt(scope, 'env', 'GROUP_HEAD')).toBe(
    '${{ github.event.merge_group.head_sha }}'
  );
  const body = jsonString(scope?.['run']);
  if (!body) throw new Error('Missing UI scope check');
  expect(valueAt(ui, 'jobs', 'ui-quality-report', 'env', 'UI_UNCHANGED')).toBe(
    "${{ (github.event_name == 'pull_request' || github.event_name == 'merge_group') && needs.ui-quality-prepare.result == 'success' && needs.ui-quality-prepare.outputs.unchanged == 'true' && needs.ui-quality-shard.result == 'skipped' }}"
  );
  return body;
}

const UNRELATED = [
  'product/games/pong/pong-client/src/game.test.tsx',
  'product/developer-tools/test-console-client/src/list.ts',
  'docs/README.md',
];
const GROUP_BASE = 'a'.repeat(40);

type ScopeRun = {
  readonly status?: string;
  readonly head?: string;
  readonly group?: Readonly<Record<string, string>>;
};

function withUiScope(
  verify: (check: (paths: string[], run?: ScopeRun) => unknown[]) => void
): void {
  const body = uiScopeScript();
  const dir = mkdtempSync(join(REPO, '.cache', 'ui-impact-'));
  try {
    writeFileSync(
      join(dir, 'git'),
      `#!/bin/bash
if [[ "$*" == "rev-parse HEAD" ]]; then echo head; exit 0; fi
if [[ "$*" == "fetch --no-tags --depth=1 origin $WANT_BASE" ]]; then exit "$FETCH"; fi
[[ "$*" == "diff --name-only --no-renames -z $WANT_BASE HEAD --" ]] || exit 2
printf '%b' "$CHANGES"
exit "$STATUS"
`,
      { mode: 0o755 }
    );
    const output = join(dir, 'output');
    verify((paths, run = {}) => {
      writeFileSync(output, '');
      const result = spawnSync('bash', ['-c', body], {
        cwd: dir,
        env: {
          PATH: dir + ':' + process.env['PATH'],
          RUNNER_TEMP: dir,
          GITHUB_OUTPUT: output,
          GITHUB_SHA: run.head ?? 'head',
          CHANGES: paths.map((path) => path + '\\0').join(''),
          STATUS: run.status ?? '0',
          GITHUB_EVENT_NAME: run.group ? 'merge_group' : 'pull_request',
          WANT_BASE: run.group ? GROUP_BASE : 'HEAD^1',
          FETCH: '0',
          ...run.group,
        },
      });
      return [result.status, readFileSync(output, 'utf8')];
    });
  } finally {
    removeTree(dir);
  }
}

test('every PR gets a report, and only a proven non-UI PR can omit the sweep', () => {
  withUiScope((check) => {
    expect(check(UNRELATED)).toEqual([0, 'unchanged=true\n']);
    expect(check(UNRELATED, { status: '1' })).toEqual([1, '']);
    expect(check(UNRELATED, { head: 'stale' })).toEqual([1, '']);
    for (const path of [
      'product/games/pong/pong-client/src/game.tsx',
      'product/play/game-ui-client/src/a\nb.tsx',
      'platform/ui/ui-shared/src/colors.ts',
      'platform/i18n/locale-client/src/copy.ts',
      'apps/stack/src/storybook-intro.example.tsx',
      'product/developer-tools/storybook-harness/storybook/preview.ts',
      '.github/workflows/ui-quality.yml',
    ])
      expect(check([...UNRELATED, path])).toEqual([0, '']);
    expect(check([])).toEqual([1, '']);
  });
});

test('a queue group omits the sweep only when its parent to combined diff has no UI inputs', () => {
  withUiScope((check) => {
    const group = { GROUP_BASE, GROUP_HEAD: 'head' };
    expect(check(UNRELATED, { group })).toEqual([0, 'unchanged=true\n']);
    expect(
      check([...UNRELATED, 'platform/ui/ui-shared/src/colors.ts'], { group })
    ).toEqual([0, '']);
    expect(check(UNRELATED, { group, status: '1' })).toEqual([1, '']);
    expect(check([], { group })).toEqual([1, '']);
    for (const broken of [
      { FETCH: '1' },
      { GROUP_BASE: 'main' },
      { GROUP_BASE: '' },
      { GROUP_HEAD: 'other' },
      { GROUP_BASE: 'head', GROUP_HEAD: 'head' },
    ])
      expect(check(UNRELATED, { group: { ...group, ...broken } })).toEqual([
        1,
        '',
      ]);
  });
});
