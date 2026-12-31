import { afterEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import {
  fixture,
  newPackage,
  newTool,
  oldTool,
  removeFixtures,
} from './reorg-fixture';
import { isolateGitFixtures } from './test-git';

isolateGitFixtures();

afterEach(removeFixtures);

const edit = (file: string, find: string, count?: number) => ({
  file,
  find,
  replace: 'new',
  ...(count === undefined ? {} : { count }),
});

test('one check reports every problem and changes nothing', () => {
  const { root, git, run, write, registry, registryPath } = fixture();
  const long = 'q'.repeat(150);
  write(
    registryPath,
    JSON.stringify({
      ...registry,
      contexts: [
        ...registry.contexts,
        { id: 'gone', tier: 'product', test: 'Gone.', specsFrom: 'specs/gone' },
      ],
      specFiles: [],
    })
  );
  write(
    oldTool + '/reorg/text-edits/example.json',
    JSON.stringify([
      edit('guide.md', 'special', 3),
      edit('guide.md', long),
      edit('absent.md', 'x'),
    ])
  );
  write('apps/demo/occupied', 'keep');
  git('add', 'apps/demo/occupied');
  unlinkSync(join(root, 'pkgs/x/src/local.ts'));
  const before = git('status', '--porcelain');
  for (const mode of ['--check', '--write']) {
    const { code, stderr } = run(mode);
    expect(code).toBe(1);
    expect(
      stderr.split('\n').filter((line) => line.startsWith('[reorg]'))
    ).toEqual([
      '[reorg] missing-source: Missing both specs/gone and product/gone/specs',
      '[reorg] collision: Destination exists: apps/demo is tracked',
      '[reorg] unmapped: Unmapped tracked path: specs/root.yaml (1 files)',
      '[reorg] missing-source: Missing source: pkgs/x/src/local.ts',
      '[reorg] text-edit: guide.md: expected 3 occurrences, found 2: "special"',
      `[reorg] text-edit: guide.md: expected 1 occurrences, found 0: "${'q'.repeat(100)}"`,
      '[reorg] text-edit: absent.md: expected 1 occurrences, found 0: "x" (not a tracked text file)',
      '[reorg] 7 problems; nothing was changed',
    ]);
  }
  expect(git('status', '--porcelain')).toBe(before);
});

test('--registry and --text-edits replace the committed inputs', () => {
  const { root, read, run, write, registry, registryPath } = fixture();
  write(registryPath, JSON.stringify({ ...registry, apps: [] }));
  const alternative = join(root, '.cache/registry.json');
  write('.cache/registry.json', JSON.stringify(registry));
  write('.cache/edits/one.json', JSON.stringify([edit('guide.md', '#test')]));
  const inputs = ['--text-edits', join(root, '.cache/edits')];
  const { code, stderr } = run('--write', '--registry', alternative, ...inputs);
  expect(code, stderr).toBe(0);
  expect(read('guide.md')).toStartWith('@product/ynew @apps/demo');
  expect(existsSync(join(root, 'apps/old-demo'))).toBe(false);
  expect(run('--check', '--text-edits', 'absent').stderr).toContain(
    'No text edits at'
  );
});

test('--purge-ignored deletes ignored leftovers so the old directories disappear', () => {
  const { root, git, run, write } = fixture();
  write('.gitignore', 'node_modules\n.cache\ndist\npkgs/x/generated.css\n');
  git('add', '.gitignore');
  write('pkgs/x/generated.css', 'generated');
  write('pkgs/x/node_modules/dep/index.js', 'ignored');
  write('libs/retired/dist/index.js', 'ignored');
  write('apps/old-demo/.cache/state', 'ignored');
  mkdirSync(join(root, 'specs/empty/nested'), { recursive: true });
  const kept = join(root, newPackage, 'notes.txt');
  const { code, stderr } = run('--write', '--purge-ignored');
  expect(code, stderr).toBe(0);
  for (const path of ['libs', 'pkgs', 'specs', 'apps/old-demo'])
    expect(existsSync(join(root, path)), path).toBe(false);
  expect(existsSync(kept)).toBe(true);
  expect(existsSync(join(root, 'node_modules'))).toBe(true);
});

test('a second run can purge leftovers whose ignore rule already moved', () => {
  const { root, git, run, write } = fixture();
  write('.gitignore', 'node_modules\n.cache\ndist\npkgs/x/generated.css\n');
  git('add', '.gitignore');
  write('pkgs/x/generated.css', 'generated');
  expect(run('--write').code).toBe(0);
  const again = run('--write');
  expect(again.code, again.stderr).toBe(0);
  expect(existsSync(join(root, 'pkgs/x/generated.css'))).toBe(true);
  expect(run('--write', '--purge-ignored').code).toBe(0);
  expect(existsSync(join(root, 'pkgs'))).toBe(false);
  write('pkgs/x/work.ts', 'export {};');
  expect(run('--write', '--purge-ignored').stderr).toContain(
    'pkgs/x/work.ts is untracked in a directory that already moved'
  );
  expect(existsSync(join(root, 'pkgs/x/work.ts'))).toBe(true);
});

test('a destination left by an earlier run needs --purge-ignored', () => {
  const { root, run, write } = fixture();
  const stale = newTool + '/node_modules/stale.js';
  write(stale, 'ignored');
  const refused = run('--write');
  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain(
    `Destination exists: ${newTool} is only an untracked leftover from an earlier run; pass --purge-ignored, or run: git clean -fdx -- ${newTool}`
  );
  expect(existsSync(join(root, oldTool))).toBe(true);
  const { code, stderr } = run('--write', '--purge-ignored');
  expect(code, stderr).toBe(0);
  expect(existsSync(join(root, stale))).toBe(false);
});

test('--purge-ignored never deletes a destination file git does not ignore', () => {
  const { read, run, write } = fixture();
  write(newPackage + '/work.ts', 'mine');
  const { code, stderr } = run('--write', '--purge-ignored');
  expect(code).toBe(1);
  expect(stderr).toContain(
    `${newPackage} holds untracked files git does not ignore (${newPackage}/work.ts)`
  );
  expect(read(newPackage + '/work.ts')).toBe('mine');
});

test('manual findings are grouped by file and reviewed files are left out', () => {
  const { git, read, run, write } = fixture();
  write('notes/a.md', '@pkgs/zz\nlibs/a');
  write('notes/b.md', 'libs/a');
  write('fixtures/deep/c.ts', "'@libs/a'");
  write(
    oldTool + '/reorg/manual-allow.json',
    JSON.stringify([
      { file: 'fixtures/**', reason: 'invented names' },
      { file: 'guide.md', reason: 'invented names' },
    ])
  );
  git('add', '.');
  const { code, stdout, stderr } = run('--write');
  expect(code, stderr).toBe(0);
  expect(stdout.match(/^ +[0-9]+ notes.*$/gm)).toEqual([
    '    2 notes/a.md',
    '    1 notes/b.md',
  ]);
  expect(stdout).not.toContain('guide.md');
  expect(stdout).not.toContain('fixtures/deep');
  const report = read('.cache/reorg/manual-by-file.txt');
  expect(report).toContain(
    '    2 notes/a.md\n        1: @pkgs/zz\n        2: libs/a\n'
  );
  expect(report).toContain('    1 notes/b.md\n        1: libs/a\n');
});

test('an allowance without a reason is refused', () => {
  const { run, write } = fixture();
  write(
    oldTool + '/reorg/manual-allow.json',
    JSON.stringify([{ file: 'guide.md', reason: ' ' }])
  );
  expect(run('--check').stderr).toContain('needs a file and a reason');
});
