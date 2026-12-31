import { describe, expect, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { openingObserverScript } from '@apps/stack/opening-frames';
import { openingThemeIssues } from '@platform/ui-shared/testing';
import { openingDocument } from '@product/app-shell-vite-server/design-system-plugins';
import { waitForApiBooted, waitForHttp } from '../scripts/free-port';

const repoRoot = join(import.meta.dirname, '../../..');

function source(path: string): string {
  return readFileSync(join(repoRoot, path), 'utf8');
}

function declaresAppearanceBeforeStartup(): void {
  for (const app of ['client', 'stack', 'developer-console']) {
    const subject =
      app === 'client' ? 'application' : app === 'stack' ? 'site' : 'harness';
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
  for (const app of ['client', 'stack']) {
    const html = openingDocument(
      repoRoot,
      app === 'client' ? 'application' : 'site'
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
  const classify = source(
    'platform/sync-engine/sync-engine-shared/src/classify.ts'
  );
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
  for (const app of ['client', 'stack']) {
    const config = source(`apps/${app}/vite.config.mts`);
    expect(config).toContain('warmup:');
    expect(config).toContain('...designSystem.warmup');
    expect(config).not.toMatch(/\.css['"]/);
  }
}

function usesWorkspaceWatcherPolicy(): void {
  for (const app of ['client', 'stack']) {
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

test('startup releases each accepted web and API probe body without reading a live stream', async () => {
  const origin = 'http://127.0.0.1:5173';
  let cancelled = 0;
  const response = () =>
    new Response(
      new ReadableStream({
        cancel() {
          cancelled += 1;
        },
      })
    );
  const fetch = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(response());
  try {
    await waitForHttp(origin);
    await waitForApiBooted(origin);
    expect(cancelled).toBe(2);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]?.[0]).toBe(origin + '/api/query');
    expect(fetch.mock.calls[1]?.[1]?.method).toBe('POST');
  } finally {
    fetch.mockRestore();
  }
});

test('startup reads fatal configuration errors and stops polling immediately', async () => {
  const response = new Response('api misconfigured', { status: 503 });
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(response);
  try {
    await expect(waitForApiBooted('http://127.0.0.1:5173')).rejects.toThrow(
      'failed to boot: api misconfigured'
    );
    expect(response.bodyUsed).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    fetch.mockRestore();
  }
});

function isolatedOpeningPage() {
  const page = {
    get top() {
      return this;
    },
  };
  const frames: Array<() => void> = [];
  const clicks: Array<(e: unknown) => void> = [];
  function Observer() {
    return { observe: () => undefined };
  }
  class Control {
    closest(selector: string) {
      return selector === '[data-testid="settings"]' ? this : null;
    }
    checkVisibility() {
      return true;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 30, height: 30, right: 30, bottom: 30 };
    }
    contains(node: unknown) {
      return node === this;
    }
  }
  const control = new Control();
  const context = {
    window: page,
    location: { pathname: '/more' },
    document: {
      addEventListener: (_type: string, cb: (e: unknown) => void) =>
        clicks.push(cb),
      querySelectorAll: (s: string) =>
        s === '[data-testid="settings-page"]' ? [control] : [],
      querySelector: () => null,
      elementFromPoint: () => control,
    },
    Element: Control,
    innerWidth: 320,
    innerHeight: 480,
    MutationObserver: Observer,
    PerformanceObserver: Observer,
    performance: { now: () => 123, getEntriesByName: () => [] },
    requestAnimationFrame: (cb: () => void) => frames.push(cb),
  };
  return { context, control, frames, clicks };
}

test('the opening observer samples in an isolated page until settings survive two frames', async () => {
  const { context, control, frames, clicks } = isolatedOpeningPage();
  runInNewContext(
    openingObserverScript({
      settings: 'settings',
      menu: 'menu',
      settingsPage: 'settings-page',
      spinner: '.spinner',
    }),
    context
  );
  for (const click of clicks) click({ isTrusted: true, target: control });
  for (let frame = 0; frame < 2; frame++) {
    expect(frames).toHaveLength(1);
    frames.shift()?.();
    await Promise.resolve();
  }
  expect(frames).toHaveLength(0);
  expect(
    runInNewContext('window.__observedAppOpening().result', context)
  ).toMatchObject({
    runtimeSettingsVisible: true,
    settingsAtMs: 123,
    spinnerFrames: 0,
  });
});
