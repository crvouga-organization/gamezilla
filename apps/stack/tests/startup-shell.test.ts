import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { EXPERIENCE_TARGETS } from '@platform/observability-shared/experience-metrics';
import { startupShellIssues } from '@platform/ui-shared/testing';
import { CLIENT_STAGES } from '@product/app-shell-client/game-chunks';
import { openingDocument } from '@product/app-shell-vite-server/design-system-plugins';
import {
  RETURNING_STAGE,
  transformFreshLandingDocument,
} from '@product/app-shell-vite-server/fresh-landing';
import {
  armIdleBoot,
  armOpeningDownload,
  IDLE_BOOT_DELAY_MS,
} from '../src/fresh-landing-idle-boot';
import { openingReady } from '../src/opening-ready';

const opening = openingDocument(join(import.meta.dir, '../../..'), 'site');

test('the opening document paints navigation in the product palette', async () => {
  const html = await Bun.file(join(import.meta.dir, '..', 'index.html')).text();
  expect(startupShellIssues(opening.render(html), 'product')).toEqual([]);
});

test('the full runtime is prepared across turns before it is painted', async () => {
  const main = await Bun.file(join(import.meta.dir, '../src/main.tsx')).text();
  const runtime = await Bun.file(
    join(import.meta.dir, '../src/full-browser-runtime.tsx')
  ).text();
  const bridge = await Bun.file(
    join(import.meta.dir, '../src/cold-runtime-bridge.ts')
  ).text();
  expect(main).toMatch(
    /prepare: \(mod\) =>\s*mod\.prepareFullBrowserRuntime\(http, args\.frame, contact\.allowed\)/
  );
  expect(main).toMatch(
    /show: \(mod\) =>\s*new Promise\(\(onComplete\) => \{\s*args\.onLoaded\(\{ component: mod\.FullBrowserApp, onComplete \}\);\s*\}\)/
  );
  expect(main).toMatch(
    /shown: \(acted\) => \{[^}]*if \(prefetchRequested \|\| acted\) dispatchPrefetchNow\(\);/
  );
  const prepared = bridge.indexOf('await ports.prepare(runtime)');
  const painted = bridge.indexOf('ports.show(runtime)');
  const complete = bridge.indexOf('await complete');
  const left = bridge.indexOf('ports.leave()');
  const replay = bridge.indexOf('ports.later(() => {');
  expect(prepared).toBeGreaterThan(-1);
  expect(painted).toBeGreaterThan(prepared);
  expect(complete).toBeGreaterThan(painted);
  expect(left).toBeGreaterThan(complete);
  expect(replay).toBeGreaterThan(left);
  expect(runtime.includes('stageFullRuntime')).toBe(true);
});

test('the app mounts behind the first screen, which is painted before it', async () => {
  const main = await Bun.file(join(import.meta.dir, '../src/main.tsx')).text();
  const boot = main.slice(main.indexOf('function AppBoot('));
  expect(boot).toMatch(
    /<OpeningHandover\s+behind=\{coldEntry\}[^>]*onComplete=\{slot\.onComplete\}\s*>\s*<slot\.component/
  );
  expect(boot.indexOf('<ColdSpacesShell')).toBeGreaterThan(-1);
  expect(boot.indexOf('<OpeningHandover')).toBeGreaterThan(
    boot.indexOf('<ColdSpacesShell')
  );
});

test('everything behind the first screen is hidden from before the app mounts until that screen leaves', async () => {
  const main = await Bun.file(join(import.meta.dir, '../src/main.tsx')).text();
  expect(main).toMatch(
    /props\.root\.toggleAttribute\('data-opening-behind', coldEntry\);\s*const bridge = useFullRuntime\(/
  );
  expect(main).toMatch(
    /onLeave: \(\) => \{\s*props\.root\.removeAttribute\('data-opening-behind'\);\s*setFirstScreen\(false\);/
  );
});

test('a press on the printed page is watched before the app starts to load', async () => {
  const root = await Bun.file(join(import.meta.dir, '../src/root.ts')).text();
  const main = await Bun.file(join(import.meta.dir, '../src/main.tsx')).text();
  expect(root).toContain("import './page-press';");
  expect(main).toContain('pressReleased={pagePress.released}');
});

test('the UI agent waits for product-ready before flushing so it does not collide with app-subs-boot', async () => {
  const main = await Bun.file(join(import.meta.dir, '../src/main.tsx')).text();
  expect(main).toContain("document.addEventListener('product-ready'");
  expect(main).toContain('!revealDue || !productReady');
});

test('the production browser mounts the app inside the web reward provider', async () => {
  const runtime = await Bun.file(
    join(import.meta.dir, '../src/full-browser-runtime.tsx')
  ).text();
  expect(runtime).toMatch(
    /<ApplicationRewards platform=\{undefined\}>\s*<client\.App \/>\s*<\/ApplicationRewards>/
  );
});

test.each(['../src/full-browser-runtime.tsx', '../../client/src/main.tsx'])(
  '%s never preloads code inside the task of a tap',
  async (file) => {
    const source = await Bun.file(join(import.meta.dir, file)).text();
    expect(source).toContain('preloadAfterTap({');
    expect(source).not.toMatch(/onDue=\{\(\) => \{\s*preloadNavigation\(\)/);
    expect(source).not.toMatch(/clear\(\);\s*fn\(\);/);
  }
);

test('every file a returning device preloads at once still exists', () => {
  const repoRoot = findWorkspaceRoot(import.meta.dir);
  const entries = CLIENT_STAGES[RETURNING_STAGE];
  expect(entries.length).toBeGreaterThan(0);
  const missing = entries.filter((entry) => !existsSync(join(repoRoot, entry)));
  expect(missing).toEqual([]);
});

type FakeNode = {
  readonly kind: string;
  readonly attrs: Record<string, string>;
  readonly children: FakeNode[];
  removed: boolean;
  clickHandler: ((event: unknown) => void) | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  appendChild(child: FakeNode): void;
  remove(): void;
  addEventListener(type: string, fn: (event: unknown) => void): void;
};

function fakeNode(kind: string): FakeNode {
  return {
    kind,
    attrs: {},
    children: [],
    removed: false,
    clickHandler: null,
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    removeAttribute(name) {
      delete this.attrs[name];
    },
    appendChild(child) {
      this.children.push(child);
    },
    remove() {
      this.removed = true;
    },
    addEventListener(type, fn) {
      if (type === 'click') this.clickHandler = fn;
    },
  };
}

function landingTemplate(kind: string) {
  return {
    removed: false,
    content: { cloneNode: () => fakeNode(kind) },
    remove() {
      this.removed = true;
    },
  };
}

function runLandingBoot(args: {
  readonly script: string;
  readonly pathname: string;
  readonly width: number;
  readonly savedAccountId?: string;
}) {
  const compact = landingTemplate('compact-fragment');
  const wide = landingTemplate('wide-fragment');
  const startupShell = fakeNode('startup-shell');
  const inserted: FakeNode[] = [];
  const root = {
    parentNode: {
      insertBefore(node: FakeNode) {
        inserted.push(node);
      },
    },
  };
  const doc = {
    documentElement: fakeNode('html'),
    getElementById(id: string) {
      if (id === 'fresh-landing-compact') return compact;
      if (id === 'fresh-landing-wide') return wide;
      if (id === 'root') return root;
      return null;
    },
    querySelector(selector: string) {
      return selector === '[data-startup-shell]' ? startupShell : null;
    },
    createElement: (tag: string) => fakeNode(tag),
  };
  const storage = new Map<string, string>(
    args.savedAccountId !== undefined
      ? [['lastLocalAccountId', args.savedAccountId]]
      : []
  );
  const win: Record<string, unknown> = {
    matchMedia: (query: string) => ({
      matches: args.width >= Number(/min-width: (\d+)px/.exec(query)?.[1]),
    }),
  };
  runInNewContext(args.script, {
    document: doc,
    MutationObserver: class {
      observe(): void {}
      disconnect(): void {}
    },
    window: win,
    setTimeout: (run: () => void) => run(),
    location: { pathname: args.pathname },
    localStorage: { getItem: (key: string) => storage.get(key) ?? null },
    sessionStorage: { getItem: () => null },
  });
  return { compact, wide, startupShell, inserted, win };
}

test('fresh visitor on / mounts the viewport-matched landing shell while returning visitors and other routes keep the startup shell', async () => {
  const source = await Bun.file(
    join(import.meta.dir, '..', 'index.html')
  ).text();
  const result = transformFreshLandingDocument(opening.render(source), {
    compact: '<div class="themeHost" data-mode="compact"></div>',
    wide: '<div class="themeHost" data-mode="wide"></div>',
  });
  const scriptTag = result.tags.find((tag) => tag.tag === 'script');
  const script =
    typeof scriptTag?.children === 'string' ? scriptTag.children : '';
  expect(script.length).toBeGreaterThan(0);

  const compactRun = runLandingBoot({ script, pathname: '/', width: 390 });
  expect(compactRun.inserted).toHaveLength(1);
  expect(compactRun.inserted[0]?.attrs['style']).toBeUndefined();
  expect(compactRun.inserted[0]?.attrs['data-fresh-landing-shell']).toBe(
    'compact'
  );
  expect(compactRun.inserted[0]?.children[0]?.kind).toBe('compact-fragment');
  expect(compactRun.startupShell.removed).toBe(true);
  expect(compactRun.compact.removed).toBe(true);
  expect(compactRun.wide.removed).toBe(true);

  const fakeButton = {
    closest: () => ({
      getAttribute: (name: string) =>
        name === 'data-testid' ? 'space-start' : null,
      textContent: 'New space',
    }),
  };
  compactRun.inserted[0]?.clickHandler?.({ target: fakeButton });
  expect(compactRun.win['__freshLandingClicks']).toEqual([
    { t: 'space-start', r: null, l: 'New space' },
  ]);

  const wideRun = runLandingBoot({ script, pathname: '/', width: 1440 });
  expect(wideRun.inserted[0]?.attrs['data-fresh-landing-shell']).toBe('wide');
  expect(wideRun.inserted[0]?.children[0]?.kind).toBe('wide-fragment');

  const returning = runLandingBoot({
    script,
    pathname: '/',
    width: 390,
    savedAccountId: 'acct-123',
  });
  expect(returning.inserted).toHaveLength(0);
  expect(returning.startupShell.removed).toBe(false);
  expect(returning.compact.removed).toBe(true);
  expect(returning.wide.removed).toBe(true);

  const search = runLandingBoot({ script, pathname: '/search', width: 390 });
  expect(search.inserted).toHaveLength(0);
  expect(search.startupShell.removed).toBe(false);
});

function idleBootScene(loaded: boolean) {
  const timers: { run: () => void; ms: number; cancelled: boolean }[] = [];
  const loadArms: (() => void)[] = [];
  let launches = 0;
  let started = false;
  const idle = armIdleBoot({
    loaded,
    whenLoaded: (arm) => loadArms.push(arm),
    setTimer: (run, ms) => {
      const timer = { run, ms, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    started: () => started,
    launch: () => {
      launches++;
    },
  });
  return {
    idle,
    timers,
    loadArms,
    launches: () => launches,
    start: () => {
      started = true;
    },
  };
}

// regression: first-visit-waited-eight-seconds-before-starting-the-app
test('an untouched first visit starts the app well inside the cold launch limit', () => {
  const coldLaunchLimit =
    EXPERIENCE_TARGETS.find((target) => target.id === 'cold-launch-tail')
      ?.limit ?? 0;
  expect(coldLaunchLimit).toBeGreaterThan(0);
  expect(IDLE_BOOT_DELAY_MS).toBeLessThanOrEqual(coldLaunchLimit / 4);
});

test('a first visit starts the app by itself once the page has loaded', () => {
  const scene = idleBootScene(false);
  expect(scene.timers).toEqual([]);
  for (const arm of scene.loadArms) arm();
  expect(scene.timers.map((timer) => timer.ms)).toEqual([IDLE_BOOT_DELAY_MS]);
  scene.timers[0]?.run();
  expect(scene.launches()).toBe(1);
});

test('a first visit on a page that has already loaded starts the timer at once', () => {
  const scene = idleBootScene(true);
  expect(scene.loadArms).toEqual([]);
  expect(scene.timers.map((timer) => timer.ms)).toEqual([IDLE_BOOT_DELAY_MS]);
});

test('a first visit already started by a tap does not start a timer when the page loads', () => {
  const scene = idleBootScene(false);
  scene.start();
  for (const arm of scene.loadArms) arm();
  expect(scene.timers).toEqual([]);
});

test('starting the app early cancels the waiting timer', () => {
  const scene = idleBootScene(true);
  scene.idle.cancel();
  expect(scene.timers[0]?.cancelled).toBe(true);
});

// regression: first-visit-downloads-waited-for-the-idle-timer
test('a first visit downloads the app once the landing is drawn, before the timer starts it', async () => {
  const steps: string[] = [];
  let pageLoaded = (): void => undefined;
  let landingShown = (): void => undefined;
  const shown = new Promise<void>((resolve) => {
    landingShown = resolve;
  });
  armOpeningDownload({
    loaded: false,
    whenLoaded: (arm) => {
      pageLoaded = arm;
    },
    landingShown: () => {
      steps.push('waiting for the landing');
      return shown;
    },
    download: () => steps.push('download'),
  });
  expect(steps).toEqual([]);
  pageLoaded();
  await Promise.resolve();
  expect(steps).toEqual(['waiting for the landing']);
  landingShown();
  await shown;
  await Promise.resolve();
  expect(steps).toEqual(['waiting for the landing', 'download']);
});

test('an early tap downloads the app at once and only once', async () => {
  let downloads = 0;
  const downloadNow = armOpeningDownload({
    loaded: true,
    whenLoaded: () => undefined,
    landingShown: () => Promise.resolve(),
    download: () => {
      downloads += 1;
    },
  });
  downloadNow();
  expect(downloads).toBe(1);
  await Promise.resolve();
  await Promise.resolve();
  expect(downloads).toBe(1);
});

test('a first visit asks for the opening files as soon as the landing is drawn', async () => {
  const root = await Bun.file(join(import.meta.dir, '../src/root.ts')).text();
  expect(root).toMatch(
    /armOpeningDownload\(\{[^}]*landingShown: \(\) => document\.fonts\.ready,\s*download: downloadApp,/
  );
});

// regression: start-page-stands-still-for-font-answers
test('a first visit fetches the full stylesheets ahead and leaves taking over to the app', async () => {
  const root = await Bun.file(join(import.meta.dir, '../src/root.ts')).text();
  const download = root.slice(
    root.indexOf('function downloadApp'),
    root.indexOf('function startWithFreshLanding')
  );
  expect(download).toContain("preloadOpening(document, 'opening-styles');");
  expect(download).not.toContain('evaluate');
});

describe('the full stylesheets and the start of the app', () => {
  const opened = async (args: {
    readonly sheet: Promise<unknown>;
    readonly recoveryAttempted: boolean;
  }): Promise<'started' | 'waiting' | 'refused'> => {
    const ready = openingReady({
      scripts: Promise.resolve(),
      styles: [{ evaluate: () => args.sheet }],
      recoveryAttempted: () => args.recoveryAttempted,
    }).then(
      () => 'started' as const,
      () => 'refused' as const
    );
    const turns = (async () => {
      for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
      return 'waiting' as const;
    })();
    return Promise.race([ready, turns]);
  };
  const missing = () => Promise.reject(new Error('Unable to load styles'));

  test('the app waits for its stylesheets', async () => {
    const pending = new Promise<void>(() => undefined);
    expect(await opened({ sheet: pending, recoveryAttempted: false })).toBe(
      'waiting'
    );
    expect(
      await opened({ sheet: Promise.resolve(), recoveryAttempted: false })
    ).toBe('started');
  });

  test('a missing stylesheet reloads the page once, then the app starts without it', async () => {
    expect(await opened({ sheet: missing(), recoveryAttempted: false })).toBe(
      'refused'
    );
    expect(await opened({ sheet: missing(), recoveryAttempted: true })).toBe(
      'started'
    );
  });

  test('the boot script waits for them before it imports the app', async () => {
    const boot = await Bun.file(join(import.meta.dir, '../src/boot.ts')).text();
    const styled = boot.search(
      /await openingReady\(\{\s*scripts: opening,\s*styles: preloadOpening\(document, 'opening-styles'\)\.flat\(\),\s*recoveryAttempted: STARTUP_RECOVERY\.isSet,/
    );
    expect(styled).toBeGreaterThan(-1);
    expect(boot.indexOf("import('./main')")).toBeGreaterThan(styled);
  });
});
