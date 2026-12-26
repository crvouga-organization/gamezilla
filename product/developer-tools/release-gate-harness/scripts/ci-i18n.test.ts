import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  LINGUI_CATALOG_SOURCES,
  macrosNeverCompiled,
  macrosOutsideCatalog,
  underCatalogSource,
} from '@platform/workspace-cli-harness/lingui-scope';
import { readTurboTasks } from '@platform/workspace-cli-harness/turbo-config';
import {
  BABEL_CONFIG_RELS,
  linguiCommand,
  scratchConfigSource,
} from './ci-i18n';

const REPO_ROOT = join(import.meta.dirname, '../../../..');
const MACRO = "import { t } from '@lingui/core/macro';";

describe('lingui catalog scope', () => {
  test('underCatalogSource matches files inside a source dir only', () => {
    expect(underCatalogSource('product/spaces/spaces-client/src/x.tsx')).toBe(
      true
    );
    expect(underCatalogSource('product/spaces/x/src/x.tsx')).toBe(false);
    expect(underCatalogSource('apps/api/src/api.ts')).toBe(false);
  });

  test('macrosOutsideCatalog lists macro files the extractor would skip', () => {
    expect(
      macrosOutsideCatalog([
        {
          path: 'product/spaces/spaces-client/src/spaces-screen.tsx',
          text: MACRO,
        },
        { path: 'apps/api/src/untranslated.tsx', text: MACRO },
        { path: 'apps/api/src/plain.ts', text: 'export {};' },
        { path: 'apps/api/tests/fixture.test.tsx', text: MACRO },
      ])
    ).toEqual(['apps/api/src/untranslated.tsx']);
  });

  // regression: practice-tour-catalog-registration
  test('the catalog sources are sorted, so new packages do not all append to one line', () => {
    expect([...LINGUI_CATALOG_SOURCES]).toEqual(
      [...LINGUI_CATALOG_SOURCES].sort()
    );
  });

  // regression: practice-tour-catalog-registration
  test('practice tour source changes invalidate translation verification', () => {
    const source = 'product/play/how-to-play-client/src';
    expect(LINGUI_CATALOG_SOURCES).toContain(source);
    const tasks = readTurboTasks(REPO_ROOT);
    expect(tasks['@product/release-gate-harness#ci:i18n']?.inputs).toContain(
      `$TURBO_ROOT$/${source}/**/*.{ts,tsx}`
    );
  });
});

describe('lingui catalog scope', () => {
  for (const task of [
    '//#task:i18n:compile',
    '@product/release-gate-harness#ci:i18n',
  ]) {
    test(`turbo hashes exactly the catalog sources for ${task}`, () => {
      const inputs = readTurboTasks(REPO_ROOT)[task]?.inputs ?? [];
      const prefix = task.startsWith('//#') ? '' : '$TURBO_ROOT$/';
      expect(inputs).toContain(`${prefix}apps/lingui.config.ts`);
      const sources = inputs
        .filter((input) => input.endsWith('/**/*.{ts,tsx}'))
        .map((input) =>
          input
            .slice(0, -'/**/*.{ts,tsx}'.length)
            .replace(/^\$TURBO_ROOT\$\//, '')
        )
        .sort();
      expect(sources).toEqual([...LINGUI_CATALOG_SOURCES].sort());
    });
  }

  test('ci:i18n hashes the config files the gate reads', () => {
    const inputs =
      readTurboTasks(REPO_ROOT)['@product/release-gate-harness#ci:i18n']
        ?.inputs ?? [];
    for (const config of [...BABEL_CONFIG_RELS, 'apps/client/vite.config.mts'])
      expect(inputs).toContain(`$TURBO_ROOT$/${config}`);
  });

  test('the extracted catalog is never committed', () => {
    const ignore = readFileSync(join(REPO_ROOT, '.gitignore'), 'utf8');
    expect(ignore).toContain(
      'product/app-shell/app-root-shared/locales/*/messages.po'
    );
  });
});

test('only a macro in a .ts module of the catalog is never compiled', () => {
  const hook = 'product/spaces/spaces-client/src/use-quick-play';
  expect(
    macrosNeverCompiled([
      { path: `${hook}.ts`, text: MACRO },
      { path: `${hook}.tsx`, text: MACRO },
      {
        path: 'product/spaces/spaces-client/src/routes.ts',
        text: 'export {};',
      },
      { path: 'product/spaces/spaces-client/tests/words.test.ts', text: MACRO },
    ])
  ).toEqual([`${hook}.ts`]);
});

test('the verification extracts into scratch, never the committed catalog', () => {
  // regression: ci-i18n-rewrites-committed-catalog
  const source = scratchConfigSource('/repo');
  expect(source).toContain("from '../../apps/lingui.config'");
  expect(source).toContain(
    "path: '<rootDir>/.cache/ci-i18n/{locale}/messages'"
  );
  expect(source).not.toContain('product/app-shell/app-root-shared/locales');
  expect(source).toContain('rootDir: "/repo"');
});

test('the Lingui subcommands run as scripts under this Bun, never through bunx', () => {
  // regression: ci-i18n-bunx-reads-extractor-path-as-package
  const dist = 'C:/repo/node_modules/@lingui/cli/dist';
  const command = linguiCommand('C:/bun/bun.exe', dist, 'extract', ['--clean']);
  expect(command.cmd).toBe('C:/bun/bun.exe');
  expect(command.args[0]?.replaceAll('\\', '/')).toBe(
    `${dist}/lingui-extract.js`
  );
  expect(command.args.slice(1)).toEqual(['--clean']);
  expect(command.cmd).not.toContain('bunx');
  expect(command.args).not.toContain('lingui');
});

// regression: app-env-refusal-copy-outside-lingui-scope
test('refusal messages moved to app-env remain in the production catalog', () => {
  expect(
    macrosOutsideCatalog([
      {
        path: 'product/app-shell/app-env-client/src/refused-change-copy.tsx',
        text: MACRO,
      },
      {
        path: 'product/app-shell/app-env-client/src/refused-publication-copy.tsx',
        text: MACRO,
      },
    ])
  ).toEqual([]);
});
