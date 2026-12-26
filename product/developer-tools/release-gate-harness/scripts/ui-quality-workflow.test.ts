import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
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
