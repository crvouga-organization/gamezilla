import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';

const ROOT = mkdtempSync(join(tmpdir(), 'harness-observability-'));

afterAll(() => {
  removeTree(ROOT, { whenLocked: 'leave' });
});

test('an ordinary failing spec is queryable by its exact test name', () => {
  const fixture = join(ROOT, 'failure.test.ts');
  const runner = join(import.meta.dir, '../scripts/test-spec.ts');
  const obsCli = join(
    import.meta.dir,
    '../../../infrastructure/observability-cli-server/src/cli-io.ts'
  );
  writeFileSync(
    fixture,
    `import { expect, test } from 'bun:test';\n` +
      `test('deliberate failure', () => {\n` +
      `  expect(true).toBe(false);\n` +
      `});\n`,
    'utf8'
  );
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    npm_package_name: '@fixtures/failing-spec',
  };
  delete env['OBS_READONLY_DATABASE_URL'];
  delete env['OBS_DATABASE_SCHEMA'];
  const run = spawnSync('bun', ['run', runner, fixture], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
  });
  expect(run.status, run.stderr).toBe(1);
  const reports = [
    ...run.stderr.matchAll(/^test-spec: focused report (.+)$/gm),
  ];
  expect(reports).toHaveLength(1);
  const report = reports[0]?.[1];
  if (!report) throw new Error('Expected a focused report path');
  expect(dirname(dirname(report))).toBe(join(ROOT, '.cache', 'spec-runs'));
  expect(basename(dirname(report))).toMatch(/^all-[a-zA-Z0-9]+$/);
  expect(basename(report)).toBe('report');
  expect(existsSync(join(ROOT, '.cache', 'harness-report', 'all'))).toBe(false);
  const artifactDir = join(report, 'traces');
  const artifact = join(artifactDir, 'spans.ndjson');
  expect(existsSync(artifact)).toBe(true);
  const artifactText = readFileSync(artifact, 'utf8');
  expect(artifactText).toContain('deliberate failure');
  const query = spawnSync(
    'bun',
    [
      'run',
      obsCli,
      'test',
      'deliberate failure',
      '--source',
      artifactDir,
      '--last-failure',
    ],
    { cwd: ROOT, encoding: 'utf8', env }
  );
  expect(query.status, query.stderr || query.stdout).toBe(0);
  expect(query.stdout).toContain('test.failure [ERROR]');
  expect(query.stdout).toContain('app.test.id=deliberate failure');
  expect(query.stdout).toContain('next: bun obs span');
});
