import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import {
  GAME_SURFACE_NAMES,
  renderThemeCss,
  renderTokensCss,
} from '@platform/ui-shared/css-vars';
import { DESIGN_SYSTEM_PACKAGES, designSystemPackage } from './css-resolution';

const ROOT = findWorkspaceRoot(import.meta.dirname);

function walkFiles(dir: string, suffix: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true })
    .map(String)
    .filter((file) => file.endsWith(suffix))
    .map((file) => join(dir, file));
}

function sourceCssFiles(): string[] {
  return DESIGN_SYSTEM_PACKAGES.flatMap((pkg) => {
    const { directory } = designSystemPackage(pkg);
    const roots = readdirSync(directory)
      .filter((file) => file.endsWith('.css'))
      .map((file) => join(directory, file));
    return [...roots, ...walkFiles(join(directory, 'src'), '.css')].filter(
      (file) => !file.endsWith('tokens.css') && !file.endsWith('theme.css')
    );
  });
}

function sourceTsxFiles(): string[] {
  const designSystem = new Set<string>(DESIGN_SYSTEM_PACKAGES);
  return readWorkspaces(ROOT)
    .filter(
      (workspace) =>
        workspaceTier(workspace) === 'platform' ||
        designSystem.has(workspace.name)
    )
    .flatMap(({ directory }) => walkFiles(join(directory, 'src'), '.tsx'));
}

const SYSTEM_TOKEN =
  /^--(?:color|ui-(?:color|radius|space|ring|tracking|duration|easing|activity|opacity|layer|font|line-height|leading|text|icon-size|control-size|max-width|game-art|finish|elev|drop|motion|board))-/;

function declaredTokenVariables(): Set<string> {
  const generated = `${renderTokensCss()}\n${renderThemeCss()}`;
  return new Set(
    [...generated.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(
      (match) => match[1] ?? ''
    )
  );
}

function unresolvedReferences(
  file: string,
  declared: ReadonlySet<string>
): string[] {
  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const missing: string[] = [];
  for (const match of css.matchAll(/var\(\s*(--[a-z0-9-]+)/g)) {
    const token = match[1] ?? '';
    if (SYSTEM_TOKEN.test(token) && !declared.has(token))
      missing.push(`${file}: ${token}`);
  }
  return missing;
}

function duplicatedSurfaceOverrides(file: string): string[] {
  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const hits: string[] = [];
  const pattern =
    /--(?:ui-color|color)-(?:background|surface|text)\s*:\s*var\(--ui-color-game-[^)]+\)/g;
  for (const match of css.matchAll(pattern)) {
    hits.push(`${file}: ${match[0]}`);
  }
  return hits;
}

test('every visual token referenced by design-system CSS exists in tokens or theme CSS', () => {
  const declared = declaredTokenVariables();
  const files = sourceCssFiles();
  expect(files.length).toBeGreaterThan(0);
  const missing = files.flatMap((file) => unresolvedReferences(file, declared));
  expect(missing).toEqual([]);
});

test('no board stylesheet duplicates game-surface background, surface, or text remaps', () => {
  const duplicated = sourceCssFiles().flatMap(duplicatedSurfaceOverrides);
  expect(duplicated).toEqual([]);
});

test('every game surface is declared in tokens CSS and wired in board TSX', () => {
  const tokensCss = renderTokensCss();
  for (const surface of GAME_SURFACE_NAMES) {
    expect(tokensCss).toContain(`[data-game-surface="${surface}"]`);
  }
  const tsxFiles = sourceTsxFiles();
  expect(GAME_SURFACE_NAMES).toContain('chess');
  const valid = new Set<string>(GAME_SURFACE_NAMES);
  const literalSurfaces = new Set<string>();
  for (const file of tsxFiles) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/data-game-surface="([a-z-]+)"/g)) {
      const name = match[1] ?? '';
      expect(valid.has(name), `${file}: ${name}`).toBe(true);
      literalSurfaces.add(name);
    }
  }
  const cellGrid = readFileSync(
    join(
      ROOT,
      'product/play/game-board-ui-client/src/cell-grid-board/index.tsx'
    ),
    'utf8'
  );
  expect(cellGrid).toContain("'quoridor'");
  expect(cellGrid).toContain("'sokoban'");
  expect(cellGrid).toContain("'battleship'");
  literalSurfaces.add('quoridor');
  expect([...literalSurfaces].sort()).toEqual([...GAME_SURFACE_NAMES].sort());
});
