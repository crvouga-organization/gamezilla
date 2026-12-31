import { afterEach, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  arrayOf,
  checked,
  isObjectValue,
  isString,
  objectOf,
} from '../scripts/checked-shape';
import {
  fixture,
  newPackage,
  newTool,
  projectRoot,
  removeFixtures,
} from './reorg-fixture';
import { isolateGitFixtures } from './test-git';

isolateGitFixtures();

afterEach(removeFixtures);

test('plans before writing, moves itself with git, rewrites from old locations, then does nothing', () => {
  const { root, git, read, run } = fixture();
  const check = run('--check');
  expect(check.code, check.stderr).toBe(0);
  expect(existsSync(join(root, '.cache'))).toBe(false);
  expect(git('diff', 'HEAD')).toBe('');
  const write = run('--write');
  expect(write.code, write.stderr).toBe(0);
  expect(write.stdout).toBe(check.stdout);
  expectReferencesFollow(read);
  expectProtectedFilesKept(read);
  expect(git('ls-files', 'libs', 'pkgs', 'specs')).toBe('');
  expect(git('diff', '--cached', '--name-status')).toContain('R100');
  expect(git('ls-files', '--others', '--exclude-standard')).toBe(
    newPackage + '/notes.txt\n'
  );
  const before = git('diff', 'HEAD');
  const rerun = run('--write');
  expect(rerun.code, rerun.stderr).toBe(0);
  expect(rerun.stdout).toContain('"moved":0');
  expect(git('diff', 'HEAD')).toBe(before);
});

type Read = (path: string) => string;

function expectReferencesFollow(read: Read): void {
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
    category: 'shared',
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
  expect(
    checked(
      objectOf({ workspaces: arrayOf(isString) }),
      JSON.parse(read('package.json')),
      'workspace manifest'
    ).workspaces
  ).toEqual(['apps/*', 'product/*/*', 'product/games/*/*', 'platform/*/*']);
}

function expectProtectedFilesKept(read: Read): void {
  expect(read(newPackage + '/notes.txt')).toBe('@pkgs/x');
  expect(read('pkgs/x/dist/keep')).toBe('ignored');
  expect(read('binary')).toBe('@pkgs/x\0');
  expect(read('bun.lock')).toBe('@pkgs/x');
}

test('reports each edit with its kind, line and replacement', () => {
  const { read, run } = fixture();
  expect(run('--write').code).toBe(0);
  const report = checked(
    objectOf({ edits: arrayOf(isObjectValue) }),
    JSON.parse(read('.cache/reorg/report.json')),
    'edit report'
  );
  expect(report.edits).toContainEqual({
    kind: 'resolved',
    file: 'pkgs/x/package.json',
    token: '"category":"isomorphic"',
    line: 1,
    replacement: '"category":"shared"',
  });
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
});

test('rewrites a dotted path that exists only from the repository root', () => {
  const { read, run } = fixture();
  const write = run('--write');
  expect(write.code, write.stderr).toBe(0);
  expect(read(`${newTool}/command.ts`)).toBe(
    `'bun ./${newPackage}/src/local.ts ./absent.ts'`
  );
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
  const clash = {
    oldPath: 'libs/z',
    oldName: '@libs/z',
    tier: 'product',
    context: 'other',
    newName: 'y',
  };
  write(
    registryPath,
    JSON.stringify({ ...registry, packages: [...registry.packages, clash] })
  );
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
  expect(
    checked(
      objectOf({ workspaces: arrayOf(isString) }),
      JSON.parse(read('package.json')),
      'workspace manifest'
    ).workspaces
  ).toContain('libs/*');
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
  const report = checked(
    objectOf({ edits: arrayOf(isObjectValue) }),
    JSON.parse(read('.cache/reorg/report.json')),
    'edit report'
  );
  expect(report.edits).toContainEqual({
    kind: 'heuristic',
    file: 'pkgs/x/tsconfig.json',
    token: '../../libs/fixture-cli/generated.d.ts',
    line: 1,
    replacement: '../../../../platform/build/cli/generated.d.ts',
  });
});

test('a token below its own destination directory is already in the new layout', () => {
  const { git, run, write, read } = fixture();
  write(
    'layout.md',
    'product/example/specs/root.yaml product/games/demo/specs/demo/a x/specs/demo/a'
  );
  git('add', '.');
  expect(run('--write').code).toBe(0);
  expect(read('layout.md')).toBe(
    'product/example/specs/root.yaml product/games/demo/specs/demo/a x/product/games/demo/specs/a'
  );
});

test.each(['node_modules/.bin/tool', '.cache/evidence', '.feedback'])(
  'keeps pointing at the untracked %s in the root',
  (kept) => {
    const { git, run, write, read } = fixture();
    const source = (depth: number) =>
      `join(dir, '${'../'.repeat(depth)}${kept}');`;
    write('pkgs/x/src/bin.ts', source(3));
    git('add', '.');
    const result = run('--write');
    expect(result.code, result.stderr).toBe(0);
    expect(read(`${newPackage}/src/bin.ts`)).toBe(source(5));
  }
);

test('moves a path a tracked hidden folder spells from the root', () => {
  const { git, run, write, read } = fixture();
  const action = '.github/actions/prepare/action.yml';
  write(action, 'run: bun -p "require(\'../../pkgs/x/generated.json\')"\n');
  git('add', '.');
  const result = run('--write');
  expect(result.code, result.stderr).toBe(0);
  expect(read(action)).toContain(
    `require('../../${newPackage}/generated.json')`
  );
});

test('leaves a path to the folder of all old packages alone and reports it', () => {
  const { git, run, write, read } = fixture();
  const source = `resolve(packageDir, '${projectRoot}/'); at('${projectRoot}/' + name);`;
  write('pkgs/x/src/root.ts', source);
  git('add', '.');
  const result = run('--write');
  expect(result.code, result.stderr).toBe(0);
  expect(read(`${newPackage}/src/root.ts`)).toBe(source);
  const report = checked(
    objectOf({ edits: arrayOf(isObjectValue) }),
    JSON.parse(read('.cache/reorg/report.json')),
    'edit report'
  );
  expect(report.edits).toContainEqual({
    kind: 'manual',
    file: 'pkgs/x/src/root.ts',
    token: `${projectRoot}/`,
    line: 1,
  });
});

test('a relative specifier that still resolves after the move stays byte-identical', () => {
  const { git, read, run, write } = fixture();
  const kept = [
    '../recording',
    './../recording/index',
    '../recording/',
    './sub/../deep',
    '..',
    '.',
  ];
  const imports = kept.map((path) => `import '${path}';`).join('\n');
  write('pkgs/x/tests/recording.ts', 'export {};');
  write('pkgs/x/tests/recording/index.ts', 'export {};');
  write('pkgs/x/tests/recording/deep.ts', 'export {};');
  write('pkgs/x/tests/recording/checks.ts', imports);
  write(
    'pkgs/x/tests/recording/named.ts',
    "import '../../../x/tests/recording'; import '../../../x/tests/recording/';"
  );
  git('add', '.');
  const { code, stderr } = run('--write');
  expect(code, stderr).toBe(0);
  const moved = newPackage + '/tests/recording';
  expect(read(moved + '/checks.ts')).toBe(imports);
  expect(read(moved + '/named.ts')).toBe("import '../recording'; import './';");
});
