import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openingThemeIssues } from '@platform/ui-shared/testing';
import { openingDocument } from '@product/app-shell-vite-server/design-system-plugins';

const repoRoot = join(import.meta.dirname, '../../..');

function source(path: string): string {
  return readFileSync(join(repoRoot, path), 'utf8');
}

function declaresAppearanceBeforeStartup(): void {
  for (const app of ['product-client-ts', 'product-ts', 'harness-ts']) {
    const subject =
      app === 'product-client-ts'
        ? 'application'
        : app === 'product-ts'
          ? 'site'
          : 'harness';
    const html = openingDocument(repoRoot, subject).template(
      source(`apps/${app}/index.html`)
    );
    expect(html).toContain('<meta name="color-scheme" content="dark light"');
    const withoutLaunchImages = html.replace(
      /<link\b[^<>]*apple-touch-startup-image[^<>]*\/>/g,
      ''
    );
    expect(withoutLaunchImages).not.toMatch(
      /prefers-color-scheme|ui\.prefs\/color-scheme|data-theme/
    );
  }
}

function paintsImmediatelyWhileVitePrepares(): void {
  for (const app of ['product-client-ts', 'product-ts']) {
    const html = openingDocument(
      repoRoot,
      app === 'product-client-ts' ? 'application' : 'site'
    ).render(source(`apps/${app}/index.html`));
    expect(html).toContain('data-startup-shell');
    expect(html).toContain('startup-shell-logo');
    expect(html).not.toContain('startup-shell-name');
    expect(html).not.toContain('startup-shell-caption');
    expect(openingThemeIssues(html)).toEqual([]);
    expect(html).toContain('<script>');
  }
}

function keepsHarnessAndLucideBarrelOffBootGraph(): void {
  const main = source('apps/stack/src/main.tsx');
  const icons = source('platform/ui/ui-client/src/icons.ts');

  expect(main).not.toMatch(/['"][^'"\n]*harness[^'"\n]*['"]/);
  expect(icons).not.toMatch(/from ['"]lucide['"]/);
}

function keepsAllDialectAndIncubatingBarrelsOffBootPath(): void {
  const classify = source('platform/sync-engine/sync-engine-shared/src/classify.ts');
  const attributes = source(
    'platform/observability/observability-shared/src/attributes.ts'
  );

  expect(classify).toContain("from 'node-sql-parser/build/postgresql'");
  expect(classify).not.toMatch(/from ['"]node-sql-parser['"]/);
  expect(attributes).not.toContain('semantic-conventions/incubating');
}

function usesBrowserBufferPackage(): void {
  const polyfill = source('platform/std/polyfill-shared/src/buffer.ts');

  expect(polyfill).toContain("from 'buffer/index.js'");
  expect(polyfill).not.toMatch(/from ['"]buffer['"]/);
}

function prewarmsExpensiveFirstLoadTransforms(): void {
  for (const app of ['product-client-ts', 'product-ts']) {
    const config = source(`apps/${app}/vite.config.mts`);
    expect(config).toContain('warmup:');
    expect(config).toContain('...designSystem.warmup');
    expect(config).not.toMatch(/\.css['"]/);
  }
}

function usesWorkspaceWatcherPolicy(): void {
  for (const app of ['product-client-ts', 'product-ts']) {
    const config = source(`apps/${app}/vite.config.mts`);
    expect(config).toContain('watch: workspaceWatchOptions()');
  }
  expect(source('apps/stack/vite.config.mts')).toContain(
    'hmr: false, watch: null'
  );
}

describe('development client startup', () => {
  // regression: boot-theme-flash
  test(
    'keeps theme boot logic encapsulated in the design system while supporting light and dark before first paint',
    declaresAppearanceBeforeStartup
  );
  // regression: dev-cold-load-white-screen
  test(
    'paints immediately while Vite prepares the client graph',
    paintsImmediatelyWhileVitePrepares
  );

  test(
    'keeps the harness and the Lucide barrel off the app boot graph',
    keepsHarnessAndLucideBarrelOffBootGraph
  );

  test.each([
    'product/app-shell/app-root-shared/src/test-mutations.ts',
    'product/app-shell/app-root-shared/src/test-local-sql.ts',
    'product/app-shell/app-root-client/src/test-device-ports.ts',
  ])('uses a build-time flag for the test hook in %s', (path) => {
    expect(source(path)).toContain("import.meta.env.VITE_TEST_HOOKS !== '1'");
  });

  test(
    'keeps all-dialect and incubating barrels off the boot path',
    keepsAllDialectAndIncubatingBarrelsOffBootPath
  );

  // regression: browser-buffer-builtin-externalized
  test(
    "uses the browser Buffer package instead of Vite's Node stub",
    usesBrowserBufferPackage
  );

  test(
    'prewarms the expensive first-load transforms',
    prewarmsExpensiveFirstLoadTransforms
  );

  test(
    'both web hosts use the workspace watcher policy',
    usesWorkspaceWatcherPolicy
  );
});
