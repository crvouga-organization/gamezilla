import { afterEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { isolateGitFixtures } from './test-git';

isolateGitFixtures();

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeTree(root);
});

const SCRIPT = join(import.meta.dirname, 'rehearse.ts');
const STUB = `
import { appendFileSync } from 'node:fs';
import { basename } from 'node:path';
const [, script = '', ...words] = process.argv;
const args = basename(script) === 'stub.ts' ? words : [basename(script), ...words];
appendFileSync('calls.txt', [...args, 'CI=' + (process.env.CI ?? ''), process.env.VERIFY_CI_STAGE ?? ''].join(' ').trimEnd() + '\\n');
process.stdout.write('ran ' + args[0]);
if (process.env.FAILING?.split(',').includes(args.slice(0, 2).join(' '))) process.exitCode = 1;
`;
const TOOLS = 'platform/build/tools';

function fixture() {
  const parent = mkdtempSync(join(tmpdir(), 'reorg-rehearse-'));
  roots.push(parent);
  const root = join(parent, 'lead');
  const scratch = join(parent, 'scratch');
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const names = ['reorg', 'generate', 'cache:sync', 'lint:naming', 'lint:root'];
  const scripts = names.map((name) => [name, `bun run stub.ts ${name}`]);
  write('stub.ts', STUB);
  write('.gitignore', 'calls.txt\nnode_modules\n');
  write(
    'package.json',
    JSON.stringify({ name: 'lead', scripts: Object.fromEntries(scripts) })
  );
  for (const tool of [
    'reorg/completeness-check.ts',
    'reorg/format.ts',
    'reorg/types-rest.ts',
    'scripts/type-batch.ts',
  ])
    write(`${TOOLS}/${tool}`, "import '../../../../stub';");
  execFileSync(process.execPath, ['install'], { cwd: root, stdio: 'ignore' });
  git('init', '-q');
  git('add', '.');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.org',
    'commit',
    '-qm',
    'fixture'
  );
  const run = (failing: string, ...args: string[]) => {
    const { exitCode, stdout, stderr } = Bun.spawnSync(
      [process.execPath, SCRIPT, '--dir', scratch, ...args],
      { cwd: root, env: { ...process.env, FAILING: failing } }
    );
    return {
      code: exitCode,
      stdout: stdout.toString(),
      stderr: stderr.toString(),
    };
  };
  const calls = () =>
    readFileSync(join(scratch, 'calls.txt'), 'utf8').trimEnd().split('\n');
  return { root, scratch, git, write, run, calls };
}

function results(stdout: string): readonly string[] {
  return stdout
    .split('\n')
    .filter((line) => line.startsWith('| '))
    .slice(2)
    .map((line) => line.split(' | ').slice(0, 2).join(' ').slice(2));
}

test('runs every gate after a failing one and leaves the lead worktree alone', () => {
  const { root, scratch, git, run, calls, write } = fixture();
  write('unfinished.ts', 'export {};');
  const before = git('status', '--porcelain', '--ignored');
  const registry = join(root, 'stub.ts');
  const { code, stdout, stderr } = run(
    'generate',
    '--keep',
    '--registry',
    registry
  );
  expect(code, stderr).toBe(1);
  expect(results(stdout)).toEqual([
    'install PASS',
    'reorg-check PASS',
    'reorg-write PASS',
    'reinstall PASS',
    'generate FAIL',
    'cache-sync PASS',
    'format PASS',
    'completeness PASS',
    'lint-naming PASS',
    'lint-root PASS',
    'types PASS',
    'types-rest PASS',
  ]);
  expect(calls()).toEqual([
    `reorg --check --registry ${registry} CI=`,
    `reorg --write --purge-ignored --no-install --no-generate --no-format --registry ${registry} CI=`,
    'generate CI=',
    'cache:sync CI=true',
    'format.ts CI=',
    `completeness-check.ts --base HEAD --registry ${registry} CI=`,
    'lint:naming CI=true',
    'lint:root CI=true pr',
    'type-batch.ts --all CI=true',
    'types-rest.ts CI=true',
  ]);
  expect(existsSync(join(scratch, 'unfinished.ts'))).toBe(false);
  expect(readFileSync(`${scratch}-logs/generate.log`, 'utf8')).toContain(
    'ran generate'
  );
  expect(git('status', '--porcelain', '--ignored')).toBe(before);
});

test('a failed write stops the run and the scratch worktree is removed', () => {
  const { scratch, git, run } = fixture();
  const { code, stdout } = run('reorg --write');
  expect(code).toBe(1);
  expect(results(stdout).slice(1, 5)).toEqual([
    'reorg-check PASS',
    'reorg-write FAIL',
    'reinstall NOT RUN',
    'generate NOT RUN',
  ]);
  expect(existsSync(scratch)).toBe(false);
  expect(git('worktree', 'list').trim().split('\n')).toHaveLength(1);
  expect(readFileSync(`${scratch}-logs/reorg-write.log`, 'utf8')).toContain(
    'ran reorg'
  );
});

test('--only requires an existing rehearsal and a known step', () => {
  const { run } = fixture();
  expect(run('', '--only', 'types').stderr).toContain('No rehearsal at');
  expect(run('', '--only', 'nonsense').stderr).toContain('Unknown step');
});

test('--only repeats one step on a kept rehearsal and a full run resets it', () => {
  const { scratch, run, calls } = fixture();
  expect(run('', '--keep').code).toBe(0);
  writeFileSync(join(scratch, 'stale.ts'), 'export {};');
  const { code, stdout } = run('', '--only', 'types');
  expect(code).toBe(0);
  expect(results(stdout)).toEqual(['types PASS']);
  expect(calls()).toHaveLength(11);
  expect(run('', '--keep').code).toBe(0);
  expect(existsSync(join(scratch, 'stale.ts'))).toBe(false);
  expect(calls()).toHaveLength(10);
}, 15_000);

test('refuses a directory it did not create or one inside the repository', () => {
  const { root, scratch, git, run } = fixture();
  git('worktree', 'add', '-q', '--detach', scratch);
  writeFileSync(join(scratch, 'work.ts'), 'mine');
  expect(run('').stderr).toContain('was not created by reorg:rehearse');
  expect(readFileSync(join(scratch, 'work.ts'), 'utf8')).toBe('mine');
  expect(run('', '--dir', join(root, 'inner')).stderr).toContain(
    'must be outside the repository'
  );
});
