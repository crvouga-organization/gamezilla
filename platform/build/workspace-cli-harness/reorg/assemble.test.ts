import { afterEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { commitsInRange, ownershipViolations } from '../scripts/spec-ownership';
import { isolateGitFixtures } from './test-git';

isolateGitFixtures();

const parents: string[] = [];
afterEach(() => {
  for (const parent of parents.splice(0)) removeTree(parent);
});

const MOVES = {
  'specs/demo/run.feature': 'product/demo/specs/run.feature',
  'libs/sample-binary': 'product/demo/sample-binary',
  'libs/guide/docs/NOTE.md': 'platform/guide/guide/docs/NOTE.md',
  'apps/demo/run.sh': 'apps/demo-new/run.sh',
};

const MOVER = `
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
if (process.argv.includes('--write')) {
  const moves = ${JSON.stringify(MOVES)};
  for (const [from, to] of Object.entries(moves)) {
    mkdirSync(dirname(to), { recursive: true });
    renameSync(from, to);
  }
  if (!process.env.ASSEMBLY_NO_SPEC_REWRITE) {
    writeFileSync('product/demo/specs/run.feature', 'Feature: rewritten\\n');
    writeFileSync('product/demo/specs/new.feature', 'Feature: generated\\n');
    rmSync('specs/demo/obsolete.feature');
  }
  writeFileSync('apps/demo-new/run.sh', '#!/bin/sh\\necho new\\n');
  rmSync('libs/obsolete.ts');
  mkdirSync('.cache/reorg', { recursive: true });
  writeFileSync('.cache/reorg/report.json', JSON.stringify({ moves }));
}
`;

function createFixture() {
  const parent = mkdtempSync(join(tmpdir(), 'reorg-assemble-'));
  parents.push(parent);
  const root = join(parent, 'lead');
  const scratch = join(parent, 'scratch');
  mkdirSync(root);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trimEnd();
  const write = (path: string, content: string | Uint8Array) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  git('init', '-q', '-b', 'prepared');
  git('config', 'user.name', 'Fixture Author');
  git('config', 'user.email', 'fixture@example.org');
  write('.gitignore', '.cache/\nnode_modules/\n');
  write('mover.ts', MOVER);
  write(
    'package.json',
    JSON.stringify({
      name: 'assembly-fixture',
      scripts: {
        reorg: 'bun mover.ts',
        generate: 'bun -e ""',
        'cache:sync': 'bun -e ""',
      },
    })
  );
  write('tools/reorg/completeness-check.ts', 'export {};\n');
  write('tools/reorg/format.ts', 'export {};\n');
  write('specs/demo/run.feature', 'Feature: base\n');
  write('specs/demo/obsolete.feature', 'Feature: old\n');
  write('libs/guide/docs/NOTE.md', 'Base note\n');
  write('libs/sample-binary', new Uint8Array([0, 1, 2, 255]));
  write('apps/demo/run.sh', '#!/bin/sh\necho old\n');
  chmodSync(join(root, 'apps/demo/run.sh'), 0o755);
  write('libs/obsolete.ts', 'export {};\n');
  execFileSync(process.execPath, ['install'], { cwd: root, stdio: 'ignore' });
  git('add', '.');
  git('commit', '-qm', 'base fixture');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  write('specs/demo/run.feature', 'Feature: prepared\n');
  write('libs/guide/docs/NOTE.md', 'Prepared note\n');
  git('add', '.');
  git('commit', '-qm', 'test: mixed preparation');
  const run = (flags: readonly string[], env = process.env) => {
    const { exitCode, stdout, stderr } = Bun.spawnSync(
      [
        process.execPath,
        join(import.meta.dirname, 'assemble.ts'),
        '--dir',
        scratch,
        ...flags,
      ],
      { cwd: root, env }
    );
    return { exitCode, stdout: stdout.toString(), stderr: stderr.toString() };
  };
  return { root, scratch, git, run, write };
}

test('assembles six verified commits and preserves the prepared and moved trees', () => {
  const { root, scratch, git, run, write } = createFixture();
  const tip = git('rev-parse', 'HEAD');
  write('local-only.ts', 'export {};\n');
  const result = run(['--branch', 'assembled', '--keep']);
  expect(result.exitCode, result.stderr).toBe(0);
  expect(result.stdout).toContain('100% R100 renames (1)');
  expect(result.stdout).toContain('100% R100 renames (3)');
  expect(result.stdout).toContain('base fixture');
  expect(git('status', '--short')).toBe('?? local-only.ts');

  const commits = commitsInRange(root, 'origin/main..assembled');
  expect(ownershipViolations(commits)).toEqual([]);
  expect(commits.map(({ files }) => files)).toEqual([
    ['specs/demo/run.feature'],
    ['libs/guide/docs/NOTE.md'],
    ['product/demo/specs/run.feature', 'specs/demo/run.feature'],
    [
      'apps/demo-new/run.sh',
      'apps/demo/run.sh',
      'libs/guide/docs/NOTE.md',
      'libs/sample-binary',
      'platform/guide/guide/docs/NOTE.md',
      'product/demo/sample-binary',
    ],
    [
      'product/demo/specs/new.feature',
      'product/demo/specs/run.feature',
      'specs/demo/obsolete.feature',
    ],
    ['apps/demo-new/run.sh', 'libs/obsolete.ts'],
  ]);
  expect(git('rev-parse', 'assembled~4^{tree}')).toBe(
    git('rev-parse', `${tip}^{tree}`)
  );
  expect(git('show', 'assembled:product/demo/specs/run.feature')).toBe(
    'Feature: rewritten'
  );
  expect(git('ls-tree', 'assembled', 'apps/demo-new/run.sh')).toMatch(
    /^100755 blob /
  );
  expect(git('rev-parse', 'assembled:product/demo/sample-binary')).toBe(
    git('rev-parse', 'HEAD:libs/sample-binary')
  );
  expect(git('log', '-6', '--format=%an', 'assembled')).toBe(
    Array.from({ length: 6 }, () => 'Fixture Author').join('\n')
  );
  expect(
    git(
      'log',
      '-6',
      '--format=%(trailers:key=Co-Authored-By)',
      'assembled'
    ).match(/Co-Authored-By: Claude Fable 5\.2 <noreply@anthropic\.com>/g)
  ).toHaveLength(6);
  expect(git('-C', scratch, 'status', '--short')).toBe('');
  git('worktree', 'remove', '--force', scratch);
});

test('check verifies a selected tip and leaves branch refs untouched', () => {
  const { scratch, git, run, write } = createFixture();
  const base = git('rev-parse', 'origin/main');
  const tip = git('rev-parse', 'HEAD');
  git('branch', 'existing', base);
  write('later.ts', 'export {};\n');
  git('add', '.');
  git('commit', '-qm', 'later change');
  const result = run([
    '--base',
    base,
    '--tip',
    tip,
    '--branch',
    'existing',
    '--force',
    '--check',
  ]);
  expect(result.exitCode, result.stderr).toBe(0);
  expect(result.stdout).toContain('check passed');
  expect(git('rev-parse', 'existing')).toBe(base);
  expect(existsSync(scratch)).toBe(false);
});

test('refuses to overwrite branches or scratch files and publishes only verified commits', () => {
  const { scratch, git, run } = createFixture();
  expect(run(['--branch', 'prepared', '--force']).stderr).toContain(
    'current branch'
  );
  git('branch', 'existing', 'origin/main');
  expect(run(['--branch', 'existing']).stderr).toContain(
    'exists. Pass --force'
  );
  mkdirSync(scratch);
  writeFileSync(join(scratch, 'sentinel'), 'existing work');
  expect(run(['--branch', 'assembled']).exitCode).toBe(1);
  expect(existsSync(join(scratch, 'sentinel'))).toBe(true);
  removeTree(scratch);
  const result = run(['--branch', 'existing', '--force'], {
    ...process.env,
    ASSEMBLY_NO_SPEC_REWRITE: 'true',
  });
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('no spec changes in this phase');
  expect(git('rev-parse', 'existing')).toBe(git('rev-parse', 'origin/main'));
  expect(existsSync(scratch)).toBe(false);
});
