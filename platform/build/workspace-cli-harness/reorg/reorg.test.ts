// @io-wall-ok filesystem process
import { afterEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import type { Registry } from './plan';
import type { Edit } from './rewrite';

const oldTool = 'libs/fixture-cli';
const newTool = 'platform/build/cli';
const oldPackage = 'pkgs/x';
const newPackage = 'product/games/demo/y';
// Fixture paths are relative to its package, independent of this test's depth.
const projectRoot = ['..', '..'].join('/');
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeTree(root);
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'reorg-'));
  roots.push(root);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const write = (path: string, content: string) => {
    mkdirSync(join(root, dirname(path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  const run = (...args: string[]) => {
    const result = Bun.spawnSync(
      [
        process.execPath,
        'run',
        'reorg',
        ...args,
        '--no-install',
        '--no-generate',
        '--no-format',
      ],
      { cwd: root }
    );
    return {
      code: result.exitCode,
      stdout: result.stdout.toString(),
      stderr: result.stderr.toString(),
    };
  };
  git('init', '-q');
  const registry = demoRegistry();
  const registryPath = oldTool + '/reorg/registry.json';
  write(registryPath, JSON.stringify(registry));
  installEngine(root, write);
  writeProject(write);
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
  write('pkgs/x/notes.txt', '@pkgs/x');
  write('pkgs/x/dist/keep', 'ignored');
  return { root, git, write, read, run, registry, registryPath };
}

function demoRegistry(): Registry {
  return {
    packages: [
      {
        oldPath: oldPackage,
        oldName: '@pkgs/x',
        newName: 'y',
        tier: 'product',
        game: 'demo',
        context: 'games',
      },
      {
        oldPath: oldTool,
        oldName: '@libs/fixture-cli',
        newName: 'cli',
        tier: 'platform',
        context: 'build',
      },
    ],
    apps: [
      { oldPath: 'apps/old-demo', oldName: '@apps/old-demo', newName: 'demo' },
    ],
    contexts: [
      {
        id: 'demo',
        test: 'Runs the demo.',
        tier: 'product',
        game: true,
        specsFrom: 'specs/demo',
      },
    ],
    specFiles: [
      { from: 'specs/root.yaml', to: 'product/example/specs/root.yaml' },
    ],
    removeAfterMove: ['pkgs/tsconfig.json'],
  };
}

type WriteFile = (path: string, content: string) => void;
function installEngine(root: string, write: WriteFile) {
  write(
    oldTool + '/reorg/text-edits/example.json',
    JSON.stringify([
      {
        file: 'guide.md',
        find: 'special',
        replace: '@pkgs/x pkgs/x',
        count: 2,
      },
    ])
  );
  for (const name of ['reorg', 'plan', 'rewrite'])
    write(
      oldTool + '/reorg/' + name + '.ts',
      readFileSync(join(import.meta.dirname, name + '.ts'), 'utf8')
    );
  for (const name of ['rename-plan', 'naming-rules'])
    write(
      oldTool + '/naming/' + name + '.ts',
      readFileSync(join(import.meta.dirname, '../naming', name + '.ts'), 'utf8')
    );
  symlinkSync(
    join(import.meta.dirname, '../node_modules'),
    join(root, 'node_modules'),
    'dir'
  );
  write('.gitignore', 'node_modules\n.cache\ndist\n');
}

function writeProject(write: WriteFile) {
  write(
    'package.json',
    JSON.stringify({
      workspaces: ['apps/*', 'libs/*', 'pkgs/*'],
      scripts: { reorg: 'bun run libs/fixture-cli/reorg/reorg.ts' },
    })
  );
  write('tsconfig.json', '{}');
  write('pkgs/tsconfig.json', '{}');
  write(
    'pkgs/x/package.json',
    JSON.stringify({
      name: '@pkgs/x',
      category: 'isomorphic',
      scripts: {
        lint: 'bun ../../libs/fixture-cli/lint.ts && cd ' + projectRoot,
      },
    })
  );
  write(
    'pkgs/x/src/index.ts',
    "import './local'; import '../../../libs/fixture-cli/lint';"
  );
  write('pkgs/x/src/local.ts', 'export {};');
  write(
    'pkgs/x/tsconfig.json',
    JSON.stringify({ extends: projectRoot + '/tsconfig.json' })
  );
  write('libs/fixture-cli/lint.ts', "import '../../pkgs/x/src';");
  write(
    'apps/old-demo/main.ts',
    "import '@pkgs/x/sub'; import '@pkgs/x-extra'; import '@libs/fixture-cli';"
  );
  write('specs/demo/one.feature', 'See ../../apps/old-demo/main.ts');
  write('specs/root.yaml', 'folder: specs/demo');
  write(
    'guide.md',
    '@pkgs/x#test @apps/old-demo pkgs/x/src pkgs/x_extra spkgs/x (specs/root.yaml)\nspecial special\n@libs/${x} libs/*'
  );
  write('docs/PACKAGE_REORGANIZATION.md', '@pkgs/x');
  write('bun.lock', '@pkgs/x');
  write('binary', '@pkgs/x\0');
  write('ignores.json', '["!pkgs/x/gen/**", "!!pkgs/x/.cache"]');
}

test('plans before writing, moves itself with git, rewrites from old locations, then does nothing', () => {
  const { root, git, read, run } = fixture();
  const check = run('--check');
  expect(check.code, check.stderr).toBe(0);
  expect(existsSync(join(root, '.cache'))).toBe(false);
  expect(git('diff', 'HEAD')).toBe('');
  const write = run('--write');
  expect(write.code, write.stderr).toBe(0);
  expect(write.stdout).toBe(check.stdout);
  expect(read('apps/demo/main.ts')).toBe(
    "import '@product/y/sub'; import '@pkgs/x-extra'; import '@platform/cli';"
  );
  expect(read('guide.md')).toBe(
    '@product/y#test @apps/demo product/games/demo/y/src pkgs/x_extra spkgs/x (product/example/specs/root.yaml)\n@pkgs/x pkgs/x @pkgs/x pkgs/x\n@libs/${x} libs/*'
  );
  expect(read(newPackage + '/tsconfig.json')).toBe(
    '{"extends":"../../../../tsconfig.json"}'
  );
  expect(read(newPackage + '/src/index.ts')).toBe(
    "import './local'; import '../../../../../platform/build/cli/lint';"
  );
  expect(read(newTool + '/lint.ts')).toBe(
    "import '../../../product/games/demo/y/src';"
  );
  expect(JSON.parse(read(newPackage + '/package.json'))).toEqual({
    name: '@product/y',
    category: 'isomorphic',
    scripts: {
      lint: 'bun ../../../../platform/build/cli/lint.ts && cd ../../../..',
    },
  });
  expect(read('product/games/demo/specs/one.feature')).toBe(
    'See ../../../../apps/demo/main.ts'
  );
  expect(read('product/example/specs/root.yaml')).toBe(
    'folder: product/games/demo/specs'
  );
  expect(JSON.parse(read('package.json')).workspaces).toEqual([
    'apps/*',
    'product/*/*',
    'product/games/*/*',
    'platform/*/*',
  ]);
  expect(read(newPackage + '/notes.txt')).toBe('@pkgs/x');
  expect(read('pkgs/x/dist/keep')).toBe('ignored');
  expect(read('binary')).toBe('@pkgs/x\0');
  expect(read('bun.lock')).toBe('@pkgs/x');
  expect(read('docs/PACKAGE_REORGANIZATION.md')).toBe('@pkgs/x');
  expect(git('ls-files', 'libs', 'pkgs', 'specs')).toBe('');
  expect(git('diff', '--cached', '--name-status')).toContain('R100');
  expect(git('ls-files', '--others', '--exclude-standard')).toBe(
    newPackage + '/notes.txt\n'
  );
  const report: { edits: Edit[] } = JSON.parse(
    read('.cache/reorg/report.json')
  );
  expect(report.edits).toContainEqual({
    kind: 'manual',
    file: 'guide.md',
    token: '@libs/${x}',
    line: 3,
  });
  expect(report.edits).toContainEqual({
    kind: 'heuristic',
    file: 'pkgs/x/package.json',
    token: projectRoot,
    line: 1,
    replacement: '../../../..',
  });
  const before = git('diff', 'HEAD');
  const rerun = run('--write');
  expect(rerun.code, rerun.stderr).toBe(0);
  expect(rerun.stdout).toContain('"moved":0');
  expect(git('diff', 'HEAD')).toBe(before);
});

test('rewrites a path that follows a negation mark', () => {
  const { read, run } = fixture();
  const write = run('--write');
  expect(write.code, write.stderr).toBe(0);
  expect(read('ignores.json')).toBe(
    '["!product/games/demo/y/gen/**", "!!product/games/demo/y/.cache"]'
  );
});

test('refuses destination and name collisions before writing', () => {
  const { run, write, registry, registryPath, read } = fixture();
  write(newPackage + '/occupied', 'keep');
  expect(run('--write').stderr).toContain('Destination exists');
  expect(read(newPackage + '/occupied')).toBe('keep');
  registry.packages.push({
    oldPath: 'libs/z',
    oldName: '@libs/z',
    tier: 'product',
    context: 'other',
    newName: 'y',
  });
  write(registryPath, JSON.stringify(registry));
  expect(run('--check').stderr).toContain('Collision');
});

test('wrong text edit count fails preflight and preserves the source', () => {
  const { run, write, read } = fixture();
  write('guide.md', 'special');
  for (const mode of ['--check', '--write'])
    expect(run(mode).stderr).toContain('expected 2 occurrences');
  expect(read('guide.md')).toBe('special');
});

test('repeatable --only prefixes leave other workspaces available', () => {
  const { run, read } = fixture();
  const result = run('--write', '--only', 'pkgs/x', '--only', 'specs/demo');
  expect(result.code, result.stderr).toBe(0);
  expect(read('apps/old-demo/main.ts')).toContain('@product/y/sub');
  expect(read('product/games/demo/specs/one.feature')).toContain(
    '../../../../apps/old-demo'
  );
  expect(JSON.parse(read('package.json')).workspaces).toContain('libs/*');
});

test('rebases untracked declaration references inside a known workspace as heuristic', () => {
  const { run, write, read } = fixture();
  write(
    'pkgs/x/tsconfig.json',
    '{"include":["../../libs/fixture-cli/generated.d.ts"]}'
  );
  const result = run('--write');
  expect(result.code, result.stderr).toBe(0);
  expect(read(newPackage + '/tsconfig.json')).toContain(
    '../../../../platform/build/cli/generated.d.ts'
  );
  const report: { edits: Edit[] } = JSON.parse(
    read('.cache/reorg/report.json')
  );
  expect(report.edits).toContainEqual({
    kind: 'heuristic',
    file: 'pkgs/x/tsconfig.json',
    token: '../../libs/fixture-cli/generated.d.ts',
    line: 1,
    replacement: '../../../../platform/build/cli/generated.d.ts',
  });
});
