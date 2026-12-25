import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  boundaryViolations,
  isAestheticSource,
  viewTransitionApiViolations,
} from './design-boundary';

const ROOT = join(import.meta.dir, '../../..');

function trackedFiles(): string[] {
  return Bun.spawnSync(
    ['git', 'ls-files', '--cached', '--others', '--exclude-standard'],
    { cwd: ROOT }
  )
    .stdout.toString()
    .split('\n')
    .filter(
      (path) =>
        path !== '' && isAestheticSource(path) && existsSync(join(ROOT, path))
    );
}

const FILES = trackedFiles().map((path) => ({
  path,
  text: readFileSync(join(ROOT, path), 'utf8'),
}));

describe('the design system owns every aesthetic', () => {
  test('the repository sources are scanned', () => {
    expect(FILES.length).toBeGreaterThan(1_000);
  });

  test('no file outside it writes a raw color, font face or shadow', () => {
    expect(boundaryViolations(FILES)).toEqual([]);
  });

  test.each([
    'libs/product-brand-shared-ts/src/synthetic-identity.ts',
    'pkgs/chess-board-root-harness-ts/src/options-model.ts',
    'pkgs/ui-root-harness-ts/storybook/account-face.ts',
    'pkgs/sync-engine-harness-ts/scripts/fault-evidence.ts',
    'libs/release-gate-harness-ts/scripts/proof-bundle.ts',
    'pkgs/ui-testing-solid-dom-shared-ts/src/serialize-dom-html.ts',
  ])('reporting or fixture code at %s cannot choose its own colors', (path) => {
    expect(
      boundaryViolations([{ path, text: "const bg='#0000ff'" }])
    ).toHaveLength(1);
  });

  test('app views update without startViewTransition', () => {
    expect(viewTransitionApiViolations(FILES)).toEqual([]);
  });
});

const CSS = 'product/play/x-client/src/a.css';

describe('what the guard refuses', () => {
  const hits = (path: string, text: string) =>
    boundaryViolations([{ path, text }]);

  test('a new feature file with a hex color, rgb color, face or shadow', () => {
    expect(
      hits('product/play/x-client/src/a.tsx', "const c = '#ff0000';")
    ).toHaveLength(1);
    expect(
      hits('product/play/x-shared/src/a.ts', 'const c = `rgb(1 2 3)`;')
    ).toHaveLength(1);
    expect(hits(CSS, 'a { font-family: Arial; }')).toHaveLength(1);
    expect(hits(CSS, 'a { box-shadow: 0 1px 2px #000000; }')).toHaveLength(2);
    expect(
      hits(
        'product/play/x-client/src/a.tsx',
        'document.documentElement.getAttribute("data-theme")'
      )
    ).toHaveLength(1);
    expect(
      hits(
        'apps/product-client-ts/index.html',
        'matchMedia("(prefers-color-scheme: light)")'
      )
    ).toHaveLength(1);
    expect(
      hits(
        'product/play/x-client/src/a.ts',
        'const k = "ui.prefs/color-scheme";'
      )
    ).toHaveLength(1);
  });

  test('token references, rings and the design system itself pass', () => {
    expect(
      hits(
        CSS,
        'a { color: var(--ui-color-text); box-shadow: var(--ui-elev-card); }'
      )
    ).toEqual([]);
    expect(
      hits(
        CSS,
        'a { box-shadow: inset 0 0 0 var(--ui-ring-edge) var(--ui-color-border); }'
      )
    ).toEqual([]);
    expect(
      hits('pkgs/ui-root-client-ts/src/a.css', 'a { color: #ff0000; }')
    ).toEqual([]);
  });

  test('tests and documentation are not source', () => {
    expect(hits('product/play/x-client/tests/a.test.ts', "'#ff0000'")).toEqual(
      []
    );
    expect(hits('docs/a.md', '#ff0000')).toEqual([]);
  });
});

describe('view-transition ownership', () => {
  test('direct startViewTransition and view-transition CSS outside their owners are refused', () => {
    expect(
      boundaryViolations([
        {
          path: CSS,
          text: '.screen { view-transition-name: custom-screen; }',
        },
      ])
    ).toHaveLength(1);
    expect(
      viewTransitionApiViolations([
        {
          path: 'product/play/x-client/src/a.tsx',
          text: 'document.startViewTransition(() => {});',
        },
      ])
    ).toHaveLength(1);
    expect(
      viewTransitionApiViolations([
        {
          path: 'pkgs/ui-root-client-ts/src/view-transition.ts',
          text: 'doc.startViewTransition(() => {});',
        },
      ])
    ).toHaveLength(1);
  });
});
