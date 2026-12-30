import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  collectStaticSpecifiers,
  criticalPathViolations,
  isDeniedResolvedPath,
  isDeniedSpecifier,
  loadPathAliases,
  resolveImport,
  walkCriticalPath,
} from './client-critical-path-imports';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');

function expandAliasWildcards(target: string, segment: string): string {
  return target.replaceAll('*', segment);
}

describe('client-critical-path-imports', () => {
  test('collectStaticSpecifiers skips type-only and dynamic imports', () => {
    const specs = collectStaticSpecifiers(`
      import type { Foo } from '@product/chess-puzzle-client/x';
      import { bar } from './bar';
      export { baz } from '../baz';
      import './side';
      const x = import('./lazy');
      void lazy(() => import('@product/chess-puzzle-client/y'));
    `);
    expect(specs.sort()).toEqual(['./bar', './side', '../baz'].sort());
  });

  test('keeps every avatar style out of the opening', () => {
    expect(isDeniedSpecifier('@dicebear/collection')).toBe(true);
    expect(isDeniedSpecifier('@dicebear/collection/async')).toBe(false);
    expect(isDeniedSpecifier('@dicebear/core')).toBe(false);
  });

  // regression: opening-downloaded-the-schema-library
  test('keeps the schema library out of the opening', () => {
    expect(isDeniedSpecifier('zod')).toBe(true);
    expect(isDeniedSpecifier('zod/v4')).toBe(true);
    expect(isDeniedSpecifier('@product/spaces-shared/zodiac')).toBe(false);
  });

  // regression: flat-package-critical-path-boundaries
  test('allows eager product imports while excluding harness modules', () => {
    expect(isDeniedSpecifier('@product/chess-puzzle-client/x')).toBe(false);
    expect(
      isDeniedSpecifier('@product/game-plugins-client/game-plugins.client')
    ).toBe(false);
    expect(
      isDeniedSpecifier('@product/test-console-client/product-harness-screen')
    ).toBe(true);
    expect(isDeniedSpecifier('@sqlite.org/sqlite-wasm')).toBe(false);
    expect(isDeniedSpecifier('@product/spaces-client/x')).toBe(false);
  });

  test('allows eager chess and SQLite paths', () => {
    expect(
      isDeniedResolvedPath(
        '/repo/product/play/game-session-client/src/board.tsx'
      )
    ).toBe(false);
    expect(
      isDeniedResolvedPath('/repo/apps/client/public/sql-workers/sqlite3.wasm')
    ).toBe(false);
    expect(isDeniedResolvedPath('/repo/apps/client/src/main.tsx')).toBe(false);
  });

  // regression: opening-downloaded-the-right-click-menu
  test('keeps the right-click menu with the feedback tools that show it', () => {
    const menu = 'product/app-shell/ui-shell-client/src/context-menu.ts';
    expect(isDeniedResolvedPath(`/repo/${menu}`)).toBe(true);
    expect(
      isDeniedResolvedPath(`C:\\repo\\${menu.replaceAll('/', '\\')}`)
    ).toBe(true);
  });
});

test('the boot graph traverses explicit package exports without source aliases', () => {
  const fromFile = join(REPO_ROOT, 'apps/client/src/main.tsx');
  const specifier = '@product/ui-shell-client/tasks';
  expect(
    resolveImport({ specifier, repoRoot: REPO_ROOT, fromFile, aliases: [] })
  ).toBe(join(REPO_ROOT, 'product/app-shell/ui-shell-client/src/tasks.tsx'));
  expect(
    resolveImport({
      specifier: '@product/ui-shell-client/private-content-host',
      repoRoot: REPO_ROOT,
      fromFile,
      aliases: [],
    })
  ).toBeUndefined();
});

describe('client-critical-path resolution', () => {
  test('resolveImport maps workspace aliases and relatives', () => {
    const root = mkdtempSync(join(tmpdir(), 'crit-path-'));
    const src = join(root, 'apps/client/src');
    mkdirSync(src, { recursive: true });
    const entry = join(src, 'main.tsx');
    const child = join(src, 'child.ts');
    writeFileSync(entry, '');
    writeFileSync(child, '');
    const libDir = join(root, 'product/spaces/spaces-client/src');
    mkdirSync(libDir, { recursive: true });
    const libFile = join(libDir, 'spaces-screen.tsx');
    writeFileSync(libFile, '');

    const aliases = [
      {
        pattern: '@product/spaces-client/*',
        targets: ['product/spaces/spaces-client/src/*'],
      },
    ];
    expect(
      resolveImport({
        specifier: './child',
        fromFile: entry,
        repoRoot: root,
        aliases,
      })
    ).toBe(child);
    expect(
      resolveImport({
        specifier: '@product/spaces-client/spaces-screen',
        fromFile: entry,
        repoRoot: root,
        aliases,
      })
    ).toBe(libFile);
  });

  // regression: feedback-opfs-client-path
  test('the client resolves feedback evidence storage', () => {
    const aliases = loadPathAliases(
      join(REPO_ROOT, 'apps/client/tsconfig.json')
    );
    const pattern = aliases.find(
      (alias) => alias.pattern === '@platform/object-store-opfs-shared/*'
    )?.targets[0];
    const target = expandAliasWildcards(pattern ?? '', 'impl-cache-api');
    expect(target.includes('*')).toBe(false);
    expect(resolve(REPO_ROOT, 'apps/client', `${target}.ts`)).toBe(
      join(
        REPO_ROOT,
        'platform/object-store/object-store-opfs-shared/src/impl-cache-api.ts'
      )
    );
  });

  // regression: incomplete-sanitization-alias-wildcard
  test('alias wildcard expansion replaces every star', () => {
    expect(expandAliasWildcards('platform/*/src/*', 'impl-cache-api')).toBe(
      'platform/impl-cache-api/src/impl-cache-api'
    );
  });
});

describe('client-critical-path denylist', () => {
  test('the opening can use dinosaur data without loading artwork or a renderer', () => {
    expect(isDeniedSpecifier('@platform/dinosaur-pet-client/catalog')).toBe(
      false
    );
    expect(isDeniedSpecifier('@platform/dinosaur-pet-client/solid')).toBe(true);
    expect(isDeniedSpecifier('@platform/dinosaur-pet-client/renderer')).toBe(
      true
    );
  });

  test('keeps the puzzle-pack catalogs and seed lists out of every client graph', () => {
    for (const denied of [
      '@product/sokoban-shared/sokoban-seed-packs',
      './numberlink-seed-packs',
      '@product/game-plugins-shared/game-puzzle-packs',
      '@product/sokoban-shared/sokoban-catalog',
      './numberlink-catalog',
      '@product/numberlink-shared/numberlink-catalog.ts',
      './catalog/boxoban.json',
      './numberlink-catalog.json',
      './numberlink-tsunagi-catalog.json',
    ])
      expect({ denied, is: isDeniedSpecifier(denied) }).toEqual({
        denied,
        is: true,
      });
  });

  test('allows the inline starter pack a lesson teaches from', () => {
    for (const allowed of [
      '@product/sokoban-shared/sokoban-starter-pack',
      '@product/numberlink-shared/numberlink-catalog-puzzle',
      '@product/sokoban-shared/sokoban-puzzle-packs',
      '@product/game-puzzle-shared/content-queries',
      './catalog/warehouse-notes',
    ])
      expect({ allowed, is: isDeniedSpecifier(allowed) }).toEqual({
        allowed,
        is: false,
      });
  });
});

describe('client-critical-path walk', () => {
  test('walkCriticalPath reports a catalog reached through any module of the opening', () => {
    const root = mkdtempSync(join(tmpdir(), 'crit-catalog-'));
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ workspaces: [] })
    );
    const src = join(root, 'apps/client/src');
    mkdirSync(src, { recursive: true });
    writeFileSync(
      join(src, 'main.tsx'),
      `import { lesson } from './lesson';\nimport { packs } from './packs';\n`
    );
    writeFileSync(
      join(src, 'lesson.ts'),
      `import { starter } from './sokoban-starter-pack';\nexport const lesson = starter;\n`
    );
    writeFileSync(
      join(src, 'packs.ts'),
      `import boxoban from './catalog/boxoban.json';\nimport { all } from './sokoban-seed-packs';\nexport const packs = [boxoban, all];\n`
    );
    const { violations } = walkCriticalPath({
      entryAbs: join(src, 'main.tsx'),
      repoRoot: root,
      aliases: [],
    });
    expect(violations.map((v) => v.specifier).sort()).toEqual([
      './catalog/boxoban.json',
      './sokoban-seed-packs',
    ]);
  });

  test('walkCriticalPath reports denylist static imports', () => {
    const denied = '@product/test-console-client/product-harness-screen';
    const root = mkdtempSync(join(tmpdir(), 'crit-walk-'));
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ workspaces: [] })
    );
    const src = join(root, 'apps/client/src/shell');
    mkdirSync(src, { recursive: true });
    const entry = join(root, 'apps/client/src/main.tsx');
    const shell = join(src, 'app.tsx');
    writeFileSync(entry, `import { App } from './shell/app';\n`);
    writeFileSync(shell, `import { ProductHarnessScreen } from '${denied}';\n`);
    const { violations } = walkCriticalPath({
      entryAbs: entry,
      repoRoot: root,
      aliases: [],
    });
    expect(violations.map(({ specifier }) => specifier)).toContain(denied);
  });
});

const CRITICAL_PATH_WALK_TIMEOUT_MS = 30_000;

// regression: checkpoint-inline-type-import-critical-path
test(
  // regression: puzzle-catalogue-load-outside-prefetch
  'the opening defers code only through declared deferrals and excludes the harness',
  () => {
    const found = criticalPathViolations().map(
      (v) => `${v.fromRel} → ${v.specifier} (${v.reason})`
    );
    expect(found).toEqual([]);
  },
  CRITICAL_PATH_WALK_TIMEOUT_MS
);
