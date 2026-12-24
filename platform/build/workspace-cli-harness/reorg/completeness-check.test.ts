import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildOldRefPattern,
  checkContextDirs,
  checkGitignoreBaseline,
  checkGitRenames,
  checkManifestLayout,
  checkOldDirsRemoved,
  checkOldReferences,
  compareStoredNameLists,
  computeRenamePercent,
  countOldReferencesInText,
  type DiskManifest,
  evaluateTierAndGames,
  isExemptFromOldRefCheck,
  mapOldPathThroughRegistry,
  parseRenameStatus,
  type Registry,
  writeIgnoreBaseline,
} from './completeness-check';

const SAMPLE_REGISTRY: Registry = {
  contexts: [
    {
      id: 'billing',
      tier: 'product',
      test: 'Billing.',
      specsFrom: 'product/billing/specs',
    },
    { id: 'games', tier: 'product', test: 'Games.' },
    {
      id: 'pong',
      tier: 'product',
      test: 'Pong.',
      game: true,
      specsFrom: 'product/games/pong/specs',
    },
    { id: 'game-catalog', tier: 'product', test: 'Catalog.' },
    { id: 'payments', tier: 'platform', test: 'Payments.' },
  ],
  packages: [
    {
      oldPath: 'product/billing/billing-server',
      oldName: '@product/billing-server',
      tier: 'product',
      context: 'billing',
      newName: 'billing-server',
    },
    {
      oldPath: 'product/games/pong/pong-client',
      oldName: '@product/pong-client',
      tier: 'product',
      context: 'games',
      game: 'pong',
      newName: 'pong-client',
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
      oldPath: 'apps/api',
      oldName: '@apps/api',
      newName: 'api',
    },
  ],
  specFiles: [
    { from: 'product/journeys/specs/journeys.yaml', to: 'product/journeys/product/journeys/specs/journeys.yaml' },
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

function writeJson(file: string, data: unknown): void {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function writeText(file: string, content: string): void {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content, 'utf8');
}

function cleanDir(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) cleanDir(abs);
    else unlinkSync(abs);
  }
  rmdirSync(dir);
}

function setupMigratedRepo(dir: string, baselineFile: string): void {
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], {
    cwd: dir,
  });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir });
  writeText(
    join(dir, '.gitignore'),
    'product/billing/billing-server/secret_override.tf\napps/product-api-ts/.wrangler/\n.env\n'
  );
  writeJson(join(dir, 'product/billing/billing-server/package.json'), {
    ...BASE_PKG,
    name: '@product/billing-server',
  });
  writeText(
    join(dir, 'product/billing/billing-server/src/index.ts'),
    'export const billingVersion = 1;\nexport function charge() { return true; }\n'
  );
  writeJson(join(dir, 'product/games/pong/pong-client/package.json'), {
    ...BASE_PKG,
    name: '@product/pong-client',
  });
  writeJson(join(dir, 'pkgs/payments-root-shared-ts/package.json'), {
    ...BASE_PKG,
    name: '@pkgs/payments-root-shared-ts',
  });
  writeJson(join(dir, 'apps/api/package.json'), {
    ...BASE_PKG,
    name: '@apps/api',
  });
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'old'], { cwd: dir, stdio: 'pipe' });
  expect(writeIgnoreBaseline(dir, baselineFile)).toBeGreaterThanOrEqual(3);

  execFileSync('git', ['rm', '-rf', 'libs', 'pkgs', 'apps'], {
    cwd: dir,
    stdio: 'pipe',
  });
  writeText(
    join(dir, '.gitignore'),
    'product/billing/billing-server/secret_override.tf\napps/api/.wrangler/\n.env\n'
  );
  writeText(join(dir, 'product/billing/README.md'), '# billing\n');
  writeText(join(dir, 'product/games/README.md'), '# games\n');
  writeText(join(dir, 'platform/payments/README.md'), '# payments\n');
  writeJson(join(dir, 'product/billing/billing-server/package.json'), {
    ...BASE_PKG,
    name: '@product/billing-server',
  });
  writeText(
    join(dir, 'product/billing/billing-server/src/index.ts'),
    'export const billingVersion = 1;\nexport function charge() { return true; }\n'
  );
  writeJson(join(dir, 'product/games/pong/pong-client/package.json'), {
    ...BASE_PKG,
    name: '@product/pong-client',
  });
  writeJson(join(dir, 'platform/payments/payments-shared/package.json'), {
    ...BASE_PKG,
    name: '@platform/payments-shared',
  });
  writeJson(join(dir, 'apps/api/package.json'), {
    ...BASE_PKG,
    name: '@apps/api',
  });
  writeJson(
    join(dir, 'platform/payments/payments-shared/reorg/registry.json'),
    SAMPLE_REGISTRY
  );
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'new'], { cwd: dir, stdio: 'pipe' });
}

test('matches old scopes, old root paths, and old app paths as whole tokens', () => {
  const pattern = buildOldRefPattern(SAMPLE_REGISTRY);
  expect(
    countOldReferencesInText("import '@product/billing-server';", pattern)
  ).toBe(1);
  expect(countOldReferencesInText("import '@pkgs/foo';", pattern)).toBe(1);
  expect(
    countOldReferencesInText('path: product/games/pong/pong-client/src/a.ts', pattern)
  ).toBe(1);
  expect(
    countOldReferencesInText('path: pkgs/payments-root-shared-ts', pattern)
  ).toBe(1);
  expect(
    countOldReferencesInText('apps/api/wrangler.toml', pattern)
  ).toBe(1);
  expect(
    countOldReferencesInText('my-libs/foo and @product/billing-server', pattern)
  ).toBe(0);
  expect(countOldReferencesInText('apps/api/wrangler.toml', pattern)).toBe(0);
});

test('exempts PACKAGE_REORGANIZATION.md, registry, and release history', () => {
  expect(isExemptFromOldRefCheck('docs/PACKAGE_REORGANIZATION.md', null)).toBe(
    true
  );
  expect(
    isExemptFromOldRefCheck(
      'platform/build/workspace-cli/reorg/registry.json',
      'platform/build/workspace-cli/reorg/registry.json'
    )
  ).toBe(true);
  expect(isExemptFromOldRefCheck('CHANGELOG.md', null)).toBe(true);
  expect(isExemptFromOldRefCheck('docs/audits/bdd/RUN.md', null)).toBe(true);
  expect(
    isExemptFromOldRefCheck('product/billing/billing-server/src/a.ts', null)
  ).toBe(false);
});

test('evaluates tier and games rules from disk manifests', () => {
  const manifests: DiskManifest[] = [
    {
      relDir: 'platform/payments/payments-shared',
      tier: 'platform',
      context: 'payments',
      game: null,
      dirName: 'payments-shared',
      name: '@platform/payments-shared',
      deps: ['@product/billing-server'],
    },
    {
      relDir: 'product/billing/billing-server',
      tier: 'product',
      context: 'billing',
      game: null,
      dirName: 'billing-server',
      name: '@product/billing-server',
      deps: ['@apps/api'],
    },
    {
      relDir: 'product/games/pong/pong-client',
      tier: 'product',
      context: 'games',
      game: 'pong',
      dirName: 'pong-client',
      name: '@product/pong-client',
      deps: ['@product/chess-client', '@product/game-plugins-shared'],
    },
    {
      relDir: 'product/games/chess/chess-client',
      tier: 'product',
      context: 'games',
      game: 'chess',
      dirName: 'chess-client',
      name: '@product/chess-client',
      deps: [],
    },
    {
      relDir: 'product/game-catalog/game-plugins-shared',
      tier: 'product',
      context: 'game-catalog',
      game: null,
      dirName: 'game-plugins-shared',
      name: '@product/game-plugins-shared',
      deps: [],
    },
    {
      relDir: 'apps/api',
      tier: 'apps',
      context: null,
      game: null,
      dirName: 'api',
      name: '@apps/api',
      deps: [],
    },
  ];
  const { tierErrors, gamesErrors } = evaluateTierAndGames(manifests);
  expect(tierErrors).toEqual([
    'platform/payments-shared -> product/billing-server',
    'product/billing-server -> apps/api',
  ]);
  expect(gamesErrors).toEqual([
    'product/games/pong/pong-client -> product/games/chess/chess-client',
    'product/games/pong/pong-client -> product/game-catalog/game-plugins-shared',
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
  expect(
    mapOldPathThroughRegistry('product/billing/billing-server/dist/', SAMPLE_REGISTRY)
  ).toBe('product/billing/billing-server/dist/');
  expect(
    mapOldPathThroughRegistry('product/games/pong/pong-client/cache.json', SAMPLE_REGISTRY)
  ).toBe('product/games/pong/pong-client/cache.json');
  expect(
    mapOldPathThroughRegistry('apps/api/.wrangler/', SAMPLE_REGISTRY)
  ).toBe('apps/api/.wrangler/');
  expect(
    mapOldPathThroughRegistry('product/billing/specs/foo.feature', SAMPLE_REGISTRY)
  ).toBe('product/billing/specs/foo.feature');
  expect(
    mapOldPathThroughRegistry('product/journeys/specs/journeys.yaml', SAMPLE_REGISTRY)
  ).toBe('product/journeys/product/journeys/specs/journeys.yaml');
  expect(
    mapOldPathThroughRegistry('libs/old-removed-ts/foo.ts', SAMPLE_REGISTRY)
  ).toBeNull();
  expect(mapOldPathThroughRegistry('.env', SAMPLE_REGISTRY)).toBe('.env');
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

test('end-to-end checks pass in a migrated temp git repo and support --only', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reorg-completeness-'));
  const scratch = mkdtempSync(join(tmpdir(), 'reorg-scratch-'));
  try {
    const baselineFile = join(scratch, 'ignore-baseline.txt');
    setupMigratedRepo(dir, baselineFile);

    expect(checkOldDirsRemoved(dir).status).toBe('PASS');
    expect(
      checkOldReferences(
        dir,
        SAMPLE_REGISTRY,
        'platform/payments/payments-shared/reorg/registry.json'
      ).status
    ).toBe('PASS');
    expect(checkManifestLayout(dir).status).toBe('PASS');
    expect(checkContextDirs(dir, SAMPLE_REGISTRY).status).toBe('PASS');
    expect(checkGitRenames(dir, 'HEAD~1', SAMPLE_REGISTRY).status).toBe('PASS');
    expect(
      checkGitignoreBaseline(dir, baselineFile, SAMPLE_REGISTRY).status
    ).toBe('PASS');

    const script = join(import.meta.dirname, 'completeness-check.ts');
    const onlyOut = execFileSync(
      'bun',
      ['run', script, '--root', dir, '--only', 'manifest-layout'],
      { encoding: 'utf8' }
    );
    expect(onlyOut).toContain('PASS manifest-layout:');

    const beforeFile = join(scratch, 'stored-before.txt');
    const afterFile = join(scratch, 'stored-after.txt');
    writeText(beforeFile, 'table\tusers\n');
    writeText(afterFile, 'table\tusers\n');
    const fullOut = execFileSync(
      'bun',
      [
        'run',
        script,
        '--root',
        dir,
        '--base',
        'HEAD~1',
        '--ignore-baseline',
        baselineFile,
        '--stored-before',
        beforeFile,
        '--stored-after',
        afterFile,
      ],
      { encoding: 'utf8' }
    );
    expect(fullOut).toContain('PASS old-references:');
    expect(fullOut).toContain('PASS git-renames:');
    expect(fullOut).toContain('PASS gitignore:');
    expect(fullOut).toContain('PASS stored-names:');
  } finally {
    cleanDir(dir);
    cleanDir(scratch);
  }
});
