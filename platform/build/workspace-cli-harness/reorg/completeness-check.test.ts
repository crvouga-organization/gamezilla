import { afterEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  checkGitignoreBaseline,
  checkGitRenames,
  computeRenamePercent,
  parseRenameStatus,
  writeIgnoreBaseline,
} from './check-git';
import {
  checkContextDirs,
  checkManifestLayout,
  checkOldDirsRemoved,
  type DiskManifest,
  evaluateTierAndGames,
} from './check-layout';
import {
  buildOldRefPattern,
  checkOldReferences,
  compareStoredNameLists,
  countOldReferencesInText,
  isExemptFromOldRefCheck,
} from './check-references';
import { findRegistryPath } from './completeness-check';
import { allowanceMatcher } from './manual-allow';
import {
  isDeletedPath,
  type Registry,
  registryMoves,
  reverseMoves,
  translatePath,
} from './registry';
import { isolateGitFixtures } from './test-git';

isolateGitFixtures();

const SAMPLE_REGISTRY: Registry = {
  contexts: [
    {
      id: 'ledger',
      tier: 'product',
      test: 'Ledger.',
      specsFrom: 'specs/ledger',
    },
    { id: 'games', tier: 'product', test: 'Games.' },
    {
      id: 'darts',
      tier: 'product',
      test: 'Darts.',
      game: true,
      specsFrom: 'specs/darts',
    },
    { id: 'game-catalog', tier: 'product', test: 'Catalog.' },
    { id: 'payments', tier: 'platform', test: 'Payments.' },
    { id: 'build', tier: 'platform', test: 'Build.' },
  ],
  packages: [
    {
      oldPath: 'libs/ledger-server-ts',
      oldName: '@libs/ledger-server-ts',
      tier: 'product',
      context: 'ledger',
      newName: 'ledger-server',
    },
    {
      oldPath: 'libs/darts-client-ts',
      oldName: '@libs/darts-client-ts',
      tier: 'product',
      context: 'games',
      game: 'darts',
      newName: 'darts-client',
    },
    {
      oldPath: 'pkgs/payments-root-shared-ts',
      oldName: '@pkgs/payments-root-shared-ts',
      tier: 'platform',
      context: 'payments',
      newName: 'payments-shared',
    },
  ],
  apps: [
    {
      oldPath: 'apps/old-api-ts',
      oldName: '@apps/old-api-ts',
      newName: 'api',
    },
  ],
  specFiles: [
    { from: 'specs/voyages.yaml', to: 'product/voyages/specs/voyages.yaml' },
  ],
  deleted: ['libs/old-removed-ts'],
};

const BASE_PKG = {
  version: '0.0.0',
  private: true,
  type: 'module',
  category: 'shared',
  language: 'typescript',
};

const MOVES = registryMoves(SAMPLE_REGISTRY);
const ENGINE = 'platform/build/workspace-cli-harness/reorg';
const toNewPath = (path: string) => translatePath(path, MOVES);

function writeJson(file: string, data: unknown): void {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function writeText(file: string, content: string): void {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content, 'utf8');
}

function setupMigratedRepo(dir: string, baselineFile: string): void {
  writeOldLayout(dir);
  expect(writeIgnoreBaseline(dir, baselineFile)).toBeGreaterThanOrEqual(3);
  writeNewLayout(dir);
}

function writeOldLayout(dir: string): void {
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], {
    cwd: dir,
  });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir });
  writeText(
    join(dir, '.gitignore'),
    'libs/ledger-server-ts/secret_override.tf\napps/old-api-ts/.wrangler/\n.env\n'
  );
  writeJson(join(dir, 'libs/ledger-server-ts/package.json'), {
    ...BASE_PKG,
    name: '@libs/ledger-server-ts',
  });
  writeText(
    join(dir, 'libs/ledger-server-ts/src/index.ts'),
    'export const ledgerVersion = 1;\nexport function charge() { return true; }\n'
  );
  writeJson(join(dir, 'libs/darts-client-ts/package.json'), {
    ...BASE_PKG,
    name: '@libs/darts-client-ts',
  });
  writeJson(join(dir, 'pkgs/payments-root-shared-ts/package.json'), {
    ...BASE_PKG,
    name: '@pkgs/payments-root-shared-ts',
  });
  writeJson(join(dir, 'apps/old-api-ts/package.json'), {
    ...BASE_PKG,
    name: '@apps/old-api-ts',
  });
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'old'], { cwd: dir, stdio: 'pipe' });
}

function writeNewLayout(dir: string): void {
  execFileSync('git', ['rm', '-rf', 'libs', 'pkgs', 'apps'], {
    cwd: dir,
    stdio: 'pipe',
  });
  writeText(
    join(dir, '.gitignore'),
    'product/ledger/ledger-server/secret_override.tf\napps/api/.wrangler/\n.env\n'
  );
  writeJson(join(dir, 'product/ledger/ledger-server/package.json'), {
    ...BASE_PKG,
    name: '@product/ledger-server',
  });
  writeText(
    join(dir, 'product/ledger/ledger-server/src/index.ts'),
    'export const ledgerVersion = 1;\nexport function charge() { return true; }\n'
  );
  writeJson(join(dir, 'product/games/darts/darts-client/package.json'), {
    ...BASE_PKG,
    name: '@product/darts-client',
  });
  writeJson(join(dir, 'platform/payments/payments-shared/package.json'), {
    ...BASE_PKG,
    name: '@platform/payments-shared',
  });
  writeJson(join(dir, 'apps/api/package.json'), {
    ...BASE_PKG,
    name: '@apps/api',
  });
  writeJson(join(dir, `${ENGINE}/registry.json`), SAMPLE_REGISTRY);
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'new'], { cwd: dir, stdio: 'pipe' });
}

test('matches old scopes, old root paths, and old app paths as whole tokens', () => {
  const pattern = buildOldRefPattern(SAMPLE_REGISTRY);
  expect(
    countOldReferencesInText("import '@libs/ledger-server-ts';", pattern)
  ).toBe(1);
  expect(countOldReferencesInText("import '@pkgs/foo';", pattern)).toBe(1);
  expect(
    countOldReferencesInText('path: libs/darts-client-ts/src/a.ts', pattern)
  ).toBe(1);
  expect(
    countOldReferencesInText('path: pkgs/payments-root-shared-ts', pattern)
  ).toBe(1);
  expect(
    countOldReferencesInText('apps/old-api-ts/wrangler.toml', pattern)
  ).toBe(1);
  expect(
    countOldReferencesInText('my-libs/foo and @product/ledger-server', pattern)
  ).toBe(0);
  expect(countOldReferencesInText('apps/api/wrangler.toml', pattern)).toBe(0);
});

test('exempts the registry and release history', () => {
  expect(
    isExemptFromOldRefCheck(
      'platform/build/workspace-cli/reorg/registry.json',
      'platform/build/workspace-cli/reorg/registry.json'
    )
  ).toBe(true);
  expect(isExemptFromOldRefCheck('CHANGELOG.md', null)).toBe(true);
  expect(isExemptFromOldRefCheck('docs/audits/bdd/RUN.md', null)).toBe(true);
  expect(
    isExemptFromOldRefCheck('product/ledger/ledger-server/src/a.ts', null)
  ).toBe(false);
});

function onDisk(
  relDir: string,
  ...deps: readonly string[]
): readonly DiskManifest[] {
  const segments = relDir.split('/');
  const tier = segments[0] === 'platform' ? 'platform' : 'product';
  const dirName = segments.at(-1) ?? '';
  return [
    {
      relDir,
      tier,
      context: segments[1] ?? null,
      game: segments[1] === 'games' ? (segments[2] ?? null) : null,
      dirName,
      name: `@${tier}/${dirName}`,
      deps,
    },
  ];
}

test('evaluates tier and games rules from disk manifests', () => {
  const app = (dirName: string, ...deps: readonly string[]) =>
    ({
      relDir: `apps/${dirName}`,
      tier: 'apps',
      context: null,
      game: null,
      dirName,
      name: `@apps/${dirName}`,
      deps,
    }) as const;
  const manifests = [
    app('api', '@product/ledger-server'),
    app('stack', '@apps/api'),
    onDisk('platform/payments/payments-shared', '@product/ledger-server'),
    onDisk('product/ledger/ledger-server', '@apps/api'),
    onDisk(
      'product/games/darts/darts-client',
      '@product/snooker-client',
      '@product/game-plugins-shared'
    ),
    onDisk('product/games/snooker/snooker-client'),
    onDisk('product/game-catalog/game-plugins-shared'),
  ].flat();
  const { tierErrors, gamesErrors } = evaluateTierAndGames(manifests);
  expect(tierErrors).toEqual([
    'platform/payments-shared -> product/ledger-server',
    'product/ledger-server -> apps/api',
  ]);
  expect(gamesErrors).toEqual([
    'product/games/darts/darts-client -> product/games/snooker/snooker-client',
    'product/games/darts/darts-client -> product/game-catalog/game-plugins-shared',
  ]);
});

test('parses git rename status and computes rename percentage', () => {
  const renamed = parseRenameStatus(
    'R100\tlibs/a/f1.ts\tproduct/x/a/f1.ts\nR085\tlibs/a/f2.ts\tproduct/x/a/f2.ts\nD\tlibs/a/f3.ts\n'
  );
  const result = computeRenamePercent(
    ['libs/a/f1.ts', 'libs/a/f2.ts', 'libs/a/f3.ts'],
    renamed
  );
  expect(result.renamedCount).toBe(2);
  expect(result.missing).toEqual(['libs/a/f3.ts']);
  expect(Math.round(result.pct)).toBe(67);
});

test('maps old paths through registry and skips deleted paths', () => {
  expect(toNewPath('libs/ledger-server-ts/dist/')).toBe(
    'product/ledger/ledger-server/dist/'
  );
  expect(toNewPath('libs/darts-client-ts/cache.json')).toBe(
    'product/games/darts/darts-client/cache.json'
  );
  expect(toNewPath('apps/old-api-ts/.wrangler/')).toBe('apps/api/.wrangler/');
  expect(toNewPath('specs/ledger/foo.feature')).toBe(
    'product/ledger/specs/foo.feature'
  );
  expect(toNewPath('specs/voyages.yaml')).toBe(
    'product/voyages/specs/voyages.yaml'
  );
  expect(toNewPath('.env')).toBe('.env');
});

test('recognises deleted paths and maps new paths back to old ones', () => {
  expect(isDeletedPath('libs/old-removed-ts/foo.ts', SAMPLE_REGISTRY)).toBe(
    true
  );
  expect(isDeletedPath('libs/old-removed-tsx', SAMPLE_REGISTRY)).toBe(false);
  expect(
    translatePath('product/ledger/specs/a.feature', reverseMoves(MOVES))
  ).toBe('specs/ledger/a.feature');
});

test('compares stored-names lists accurately', () => {
  expect(
    compareStoredNameLists('table\ta\ntable\tb\n', 'table\ta\ntable\tb\n')
      .status
  ).toBe('PASS');
  const fail = compareStoredNameLists(
    'table\ta\ntable\tb\n',
    'table\ta\ntable\tc\n'
  );
  expect(fail.status).toBe('FAIL');
  expect(fail.details).toEqual(['- table\tb', '+ table\tc']);
});

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) removeTree(directory);
});

function temporary(name: string): string {
  const directory = mkdtempSync(join(tmpdir(), name));
  directories.push(directory);
  return directory;
}

function migratedRepo() {
  const dir = temporary('reorg-completeness-');
  const scratch = temporary('reorg-scratch-');
  const baseline = join(scratch, 'ignore-baseline.txt');
  setupMigratedRepo(dir, baseline);
  return { dir, scratch, baseline };
}

function runCli(dir: string, ...args: readonly string[]) {
  const { exitCode, stdout, stderr } = Bun.spawnSync(
    [
      process.execPath,
      'run',
      join(import.meta.dirname, 'completeness-check.ts'),
      '--root',
      dir,
      ...args,
    ],
    { env: process.env }
  );
  return { exitCode, stdout: stdout.toString(), stderr: stderr.toString() };
}

test('every check passes on a migrated repository', () => {
  const { dir, scratch, baseline } = migratedRepo();
  expect(findRegistryPath(dir)).toBe(`${ENGINE}/registry.json`);
  expect(checkOldDirsRemoved(dir).status).toBe('PASS');
  expect(checkManifestLayout(dir).status).toBe('PASS');
  expect(checkContextDirs(dir, SAMPLE_REGISTRY)).toMatchObject({
    status: 'PASS',
    details: [],
  });
  expect(checkGitRenames(dir, 'HEAD~1', SAMPLE_REGISTRY).status).toBe('PASS');
  expect(checkGitignoreBaseline(dir, baseline, SAMPLE_REGISTRY).status).toBe(
    'PASS'
  );
  const stored = join(scratch, 'stored.txt');
  writeText(stored, 'table\tusers\n');
  const { exitCode, stdout } = runCli(
    dir,
    '--base',
    'HEAD~1',
    '--ignore-baseline',
    baseline,
    '--stored-before',
    stored,
    '--stored-after',
    stored
  );
  expect(stdout.match(/^PASS/gm)).toHaveLength(9);
  expect(exitCode).toBe(0);
});

function movedSmallConfig(separateMoves: boolean) {
  const dir = temporary('reorg-renames-');
  const run = (...args: readonly string[]) =>
    execFileSync('git', [...args], { cwd: dir, stdio: 'pipe' });
  const from = 'libs/ledger-server-ts/tsconfig.json';
  const to = 'product/ledger/ledger-server/tsconfig.json';
  run('init', '-b', 'main');
  run('config', 'user.email', 'test@example.com');
  run('config', 'user.name', 'Test');
  writeJson(join(dir, from), { extends: '../../old/base.json' });
  run('add', '.');
  run('commit', '-m', 'old');
  mkdirSync(join(dir, 'product/ledger/ledger-server'), { recursive: true });
  run('mv', from, to);
  if (separateMoves) run('commit', '-m', 'move');
  writeText(join(dir, to), '{ "files": ["entirely", "different"] }\n');
  run('add', '.');
  run('commit', '-m', 'rewrite');
  return { dir, to, base: separateMoves ? 'HEAD~2' : 'HEAD~1', run };
}

test('a move committed before its rewrite keeps history', () => {
  const { dir, base } = movedSmallConfig(true);
  expect(checkGitRenames(dir, base, SAMPLE_REGISTRY).status).toBe('PASS');
});

test('a move squashed into its rewrite is reported as lost history', () => {
  const { dir, base } = movedSmallConfig(false);
  const { status, summary, details } = checkGitRenames(
    dir,
    base,
    SAMPLE_REGISTRY
  );
  expect(status).toBe('FAIL');
  expect(summary).toContain('all files arrived, but only 0.00% (0/1)');
  expect(details).toEqual(['libs/ledger-server-ts/tsconfig.json']);
});

test('a file missing at its registry destination fails despite its rename', () => {
  const { dir, base, to, run } = movedSmallConfig(true);
  run('mv', to, 'tsconfig.json');
  const { status, summary, details } = checkGitRenames(
    dir,
    base,
    SAMPLE_REGISTRY
  );
  expect(status).toBe('FAIL');
  expect(summary).toContain('1/1 moved files are missing');
  expect(details).toEqual([`libs/ledger-server-ts/tsconfig.json -> ${to}`]);
});

test('--only runs the named checks and fails when their input is missing', () => {
  const { dir } = migratedRepo();
  const layout = runCli(dir, '--only', 'manifest-layout');
  expect(layout.stdout).toBe('PASS manifest-layout: 4 manifests valid\n');
  const renames = runCli(dir, '--only', 'git-renames');
  expect(renames.stdout).toContain('FAIL git-renames: --base not provided');
  expect(renames.exitCode).toBe(1);
  expect(runCli(dir, '--only', 'nonsense').stderr).toContain(
    "Unknown check 'nonsense'"
  );
});

test('folders that are not registered contexts or games fail', () => {
  const { dir } = migratedRepo();
  for (const path of [
    'product/payments/a.ts',
    'product/darts/a.ts',
    'product/games/snooker/a.ts',
    'product/games/README.md',
    'platform/ledger/a.ts',
    'platform/build/.cache/a.ts',
  ])
    writeText(join(dir, path), 'x');
  expect(checkContextDirs(dir, SAMPLE_REGISTRY).details).toEqual([
    'product/darts: not a registered product context',
    'product/payments: not a registered product context',
    'platform/ledger: not a registered platform context',
    'product/games/README.md: not a registered game',
    'product/games/snooker: not a registered game',
  ]);
});

test('old references honour allowances written with old paths', () => {
  const { dir } = migratedRepo();
  const fixture = 'product/ledger/ledger-server/tests/names.test.ts';
  writeText(join(dir, fixture), "'@pkgs/zz'");
  execFileSync('git', ['add', '.'], { cwd: dir });
  writeText(join(dir, 'libs/leftover/untracked.po'), '#: libs/leftover/a.ts');
  const cli = () => runCli(dir, '--only', 'old-references').stdout;
  expect(cli()).not.toContain('untracked.po');
  expect(cli()).toContain(`${fixture}: 1`);
  writeJson(join(dir, ENGINE, 'manual-allow.json'), [
    { file: 'libs/*/tests/**', reason: 'invented names' },
  ]);
  expect(cli()).toBe('PASS old-references: no old refs found\n');
  expect(
    checkOldReferences(dir, SAMPLE_REGISTRY, {
      registryPath: `${ENGINE}/registry.json`,
      isAllowed: allowanceMatcher([]),
    }).status
  ).toBe('FAIL');
});
