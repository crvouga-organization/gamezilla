import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { CLIENT_STAGES } from '@libs/runtime-client-ts/game-chunks';
import { EXPERIENCE_TARGETS } from '@pkgs/observability-root-shared-ts/experience-metrics';
import { startupShellIssues } from '@pkgs/ui-root-shared-ts/testing';
import { openingDocument } from '@pkgs/vite-workspace-resolver-server-ts/design-system-plugins';
import {
  RETURNING_STAGE,
  transformFreshLandingDocument,
} from '@pkgs/vite-workspace-resolver-server-ts/fresh-landing';
import {
  armIdleBoot,
  IDLE_BOOT_DELAY_MS,
} from '../src/fresh-landing-idle-boot';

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
  const prepared = main.indexOf('await mod.prepareFullBrowserRuntime(http)');
  const painted = main.indexOf(
    'args.onLoaded({ component: mod.FullBrowserApp })'
  );
  expect(prepared).toBeGreaterThan(-1);
  expect(painted).toBeGreaterThan(prepared);
  const replay = main.indexOf('wallTimers.setTimeout(replay, 0)');
  expect(replay).toBeGreaterThan(painted);
  expect(main.indexOf('dispatchPrefetchNow();', painted)).toBeGreaterThan(
    replay
  );
  expect(runtime.includes('stageFullRuntime')).toBe(true);
});

test('the production browser mounts the app inside the web reward provider', async () => {
  const runtime = await Bun.file(
    join(import.meta.dir, '../src/full-browser-runtime.tsx')
  ).text();
  expect(runtime).toMatch(
    /<ApplicationRewards platform=\{undefined\}>\s*<client\.App \/>\s*<\/ApplicationRewards>/
  );
});

test('every file a returning device preloads at once still exists', () => {
  const repoRoot = join(import.meta.dir, '../../..');
  const entries = CLIENT_STAGES[RETURNING_STAGE];
  expect(entries.length).toBeGreaterThan(0);
  const missing = entries.filter(
    (entry) =>
      [...new Bun.Glob(`{apps,libs,pkgs}${entry}`).scanSync(repoRoot)]
        .length === 0
  );
  expect(missing).toEqual([]);
});

type FakeNode = {
  readonly kind: string;
  readonly attrs: Record<string, string>;
  readonly children: FakeNode[];
  removed: boolean;
  clickHandler: ((event: unknown) => void) | null;
  setAttribute(name: string, value: string): void;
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
    addEventListener(name: string, start: () => void) {
      expect(name).toBe('online-play');
      start();
    },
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
    window: win,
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

test('the web entry waits for an online choice before reading preferences or account identifiers', () => {
  const page = opening.render('');
  expect(page).toContain('data-play-choice');
  expect(page).toContain('data-online-choice disabled');
  expect(page).toContain('href="/local-chess"');
  const output = transformFreshLandingDocument(page, { compact: '', wide: '' });
  const registered: string[] = [];
  const document = {
    addEventListener(name: string) {
      registered.push(name);
    },
  };
  let source = '';
  new HTMLRewriter()
    .on('script:not([src])', {
      text(chunk) {
        source += chunk.text;
        if (chunk.lastInTextNode) {
          runInNewContext(source, { document });
          source = '';
        }
      },
    })
    .transform(page);
  for (const tag of output.tags) {
    if (tag.tag === 'script')
      runInNewContext(String(tag.children), { document });
  }
  expect(registered.length).toBeGreaterThanOrEqual(2);
  expect(registered.every((name) => name === 'online-play')).toBe(true);
});
