// @io-wall-ok filesystem network process
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { ActFailure } from '@pkgs/a11y-shared-ts/act-rule';
import {
  type ProbePoint,
  probePoints,
} from '@pkgs/a11y-shared-ts/geometry-audit';
import {
  GEOMETRY_COLLECT_SCRIPT,
  geometryProbeScript,
} from '@pkgs/a11y-shared-ts/geometry-script';
import type { GeometrySnapshot } from '@pkgs/a11y-shared-ts/geometry-snapshot';
import {
  type BrowserStage1DomBundle,
  buildStage1DomProbeScript,
  parseActFailures,
} from '@pkgs/ui-quality-shared-ts/browser-probes';
import type { RuntimeSignals } from '@pkgs/ui-quality-shared-ts/types';
import {
  CHROME_FOR_TESTING_TOOL,
  chromeForTestingBinary,
} from '@pkgs/ui-testing-bun-webview-server-ts/chrome-for-testing';
import {
  type Browser,
  type BrowserContext,
  type CDPSession,
  chromium,
  type Page,
} from '@playwright/test';

const READY_TIMEOUT_MS = 15_000;
const PAGE_RECYCLE_INTERVAL = 150;
const PLAY_INPUT_BINDING = '__playInput__';
const BASE_STORY_GLOBALS: Readonly<Record<string, string>> = {
  theme: 'dark',
  spaceGame: 'light-cycles',
  spaceViewpoint: 'host',
  minimizedSpace: 'none',
  safeArea: 'none',
  motion: 'reduced',
  timeStep: '0',
};

type FailedRequestEntry = {
  readonly url: string;
  readonly status: number;
  readonly resourceType: string;
};

export type WorkerPageHandle = {
  readonly page: Page;
  readonly cdp: CDPSession | null;
  readonly viewport: { width: number; height: number };
  readonly pageErrors: string[];
  readonly consoleErrors: string[];
  readonly failedRequests: FailedRequestEntry[];
  loaded: boolean;
  fontsReady: boolean;
  currentStoryId: string | null;
  handled: number;
};

export async function buildAuditTreeInitScript(): Promise<string> {
  const auditEntry = resolve(import.meta.dirname, 'browser-audit.ts');
  const built = await Bun.build({
    entrypoints: [auditEntry],
    files: {
      [auditEntry]: `
        import { auditTree } from '@pkgs/a11y-shared-ts/audit';
        Object.defineProperty(window, '__uiQualityAuditTree__', { value: auditTree });
      `,
    },
    target: 'browser',
    format: 'iife',
    minify: true,
  });
  const output = built.outputs[0];
  if (!built.success || !output) {
    throw new Error('Failed to bundle @pkgs/a11y-shared-ts/audit');
  }
  return output.text();
}

export function resolveChromeBinary(overridePath?: string): string | undefined {
  if (overridePath && existsSync(overridePath)) return overridePath;
  const selected = spawnSync('mise', ['where', CHROME_FOR_TESTING_TOOL], {
    encoding: 'utf8',
  });
  const directory = selected.stdout?.trim();
  if (selected.status !== 0 || !directory) return undefined;
  const executable = chromeForTestingBinary(directory);
  return existsSync(executable) ? executable : undefined;
}

export function startStaticStorybook(storybookDir: string): {
  readonly baseUrl: string;
  readonly stop: () => void;
} {
  const root = resolve(storybookDir);
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const pathname = decodeURIComponent(new URL(request.url).pathname);
      const target = resolve(root, `.${pathname}`);
      if (target !== root && !target.startsWith(`${root}${sep}`)) {
        return new Response('Forbidden', { status: 403 });
      }
      const file = Bun.file(
        target === root ? resolve(root, 'index.html') : target
      );
      if (!(await file.exists()))
        return new Response('Not found', { status: 404 });
      const immutable =
        pathname.startsWith('/assets/') ||
        pathname.startsWith('/sb-common-assets/');
      return new Response(file, {
        headers: {
          'Cache-Control': immutable
            ? 'public, max-age=31536000, immutable'
            : 'no-cache',
        },
      });
    },
  });
  return {
    baseUrl: `http://127.0.0.1:${String(server.port)}`,
    stop: () => {
      server.stop(true);
    },
  };
}

export async function launchPinnedBrowser(
  overridePath?: string
): Promise<Browser> {
  const executablePath = resolveChromeBinary(overridePath);
  const args = [
    '--disable-dev-shm-usage',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
  ];
  return chromium.launch(executablePath ? { executablePath, args } : { args });
}

async function dispatchPlayClick(page: Page, input: object): Promise<void> {
  const x: unknown = Reflect.get(input, 'x');
  const y: unknown = Reflect.get(input, 'y');
  const times: unknown = Reflect.get(input, 'times');
  if (typeof x === 'number' && typeof y === 'number') {
    await page.mouse.click(x, y, { clickCount: times === 2 ? 2 : 1 });
  }
}

async function dispatchPlayKeys(page: Page, input: object): Promise<void> {
  const keys: unknown = Reflect.get(input, 'keys');
  if (!Array.isArray(keys)) return;
  for (const step of keys) {
    if (typeof step !== 'object' || step === null) continue;
    const press: unknown = Reflect.get(step, 'press');
    const key: unknown = Reflect.get(step, 'key');
    if (
      typeof key === 'string' &&
      (press === 'press' || press === 'down' || press === 'up')
    ) {
      await page.keyboard[press](key);
    }
  }
}

async function attachPlayInputBridge(context: BrowserContext): Promise<void> {
  await context.exposeBinding(
    PLAY_INPUT_BINDING,
    async ({ page }, input: unknown) => {
      if (typeof input !== 'object' || input === null) return;
      const kind: unknown = Reflect.get(input, 'kind');
      if (kind === 'click') await dispatchPlayClick(page, input);
      else if (kind === 'keys') await dispatchPlayKeys(page, input);
    }
  );
}

function attachRuntimeListeners(
  page: Page,
  pageErrors: string[],
  consoleErrors: string[],
  failedRequests: FailedRequestEntry[]
): void {
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('response', (response) => {
    if (response.status() < 400) return;
    const url = response.url();
    if (!url.startsWith('http://127.0.0.1')) return;
    failedRequests.push({
      url,
      status: response.status(),
      resourceType: response.request().resourceType(),
    });
  });
}

export async function openWorkerPage(
  browser: Browser,
  auditInitScript: string
): Promise<WorkerPageHandle> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  await context.addInitScript(auditInitScript);
  await attachPlayInputBridge(context);
  const page = await context.newPage();
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const failedRequests: FailedRequestEntry[] = [];
  attachRuntimeListeners(page, pageErrors, consoleErrors, failedRequests);
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('data:') || url.startsWith('blob:'))
      return route.continue();
    try {
      return new URL(url).hostname === '127.0.0.1'
        ? route.continue()
        : route.abort();
    } catch {
      return route.abort();
    }
  });
  const cdp = await context.newCDPSession(page).catch(() => null);
  return {
    page,
    cdp,
    viewport: { width: 390, height: 844 },
    pageErrors,
    consoleErrors,
    failedRequests,
    loaded: false,
    fontsReady: false,
    currentStoryId: null,
    handled: 0,
  };
}

export async function closeWorkerPage(handle: WorkerPageHandle): Promise<void> {
  await handle.cdp?.detach().catch(() => undefined);
  await handle.page
    .context()
    .close()
    .catch(() => undefined);
}

export async function ensureFreshPage(
  browser: Browser,
  current: WorkerPageHandle,
  auditInitScript: string,
  forceRecycle = false
): Promise<WorkerPageHandle> {
  if (
    !forceRecycle &&
    !current.page.isClosed() &&
    current.handled < PAGE_RECYCLE_INTERVAL
  ) {
    return current;
  }
  await closeWorkerPage(current);
  return openWorkerPage(browser, auditInitScript);
}

type StoryReadiness = false | { error: string | null };

export function storyReadinessInPage(storyId: string): StoryReadiness {
  const err = document.querySelector('.sb-errordisplay');
  if (err instanceof HTMLElement && getComputedStyle(err).display !== 'none')
    return {
      error: `Storybook error display visible: ${err.innerText.trim().slice(0, 200)}`,
    };
  const root = document.getElementById('storybook-root');
  if (root?.getAttribute('data-story-status') === 'error')
    return {
      error:
        root.getAttribute('data-story-error') ||
        'Storybook reported a render error',
    };
  if (root?.getAttribute('data-story-ready') !== 'true') return false;
  const completed = root.getAttribute('data-story-completed-id');
  if (
    completed !== storyId ||
    root.getAttribute('data-story-status') !== 'success'
  )
    return {
      error: `Expected ${storyId}, got incomplete or different story: ${String(completed)}`,
    };
  if (!root.childElementCount && !root.textContent?.trim())
    return { error: `Empty Storybook root for ${storyId}` };
  return { error: null };
}

function requireReady(outcome: StoryReadiness): void {
  if (!outcome) throw new Error('Story changed during capture');
  if (outcome.error !== null) throw new Error(outcome.error);
}

export async function waitForStoryReady(
  page: Page,
  storyId: string
): Promise<void> {
  const handle = await page.waitForFunction(storyReadinessInPage, storyId, {
    timeout: READY_TIMEOUT_MS,
  });
  try {
    requireReady(await handle.jsonValue());
  } finally {
    await handle.dispose();
  }
}

async function runAuditTreeInPage(page: Page): Promise<readonly ActFailure[]> {
  const raw = await page.evaluate<unknown>(() => {
    const fn: unknown = Reflect.get(window, '__uiQualityAuditTree__');
    if (typeof fn !== 'function')
      throw new Error('The accessibility audit did not initialize');
    const modals = Array.from(
      document.body.querySelectorAll('[aria-modal="true"], dialog[open]')
    ).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width >= 2 && r.height >= 2;
    });
    const target =
      modals.at(-1) ??
      document.getElementById('storybook-root') ??
      document.body;
    return Reflect.apply(fn, window, [target]);
  });
  return parseActFailures(raw);
}

async function collectGeometryInPage(page: Page) {
  const snapshot = await page.evaluate<GeometrySnapshot>(
    GEOMETRY_COLLECT_SCRIPT
  );
  const points = probePoints(snapshot);
  const results =
    points.length > 0
      ? await page.evaluate<string[]>(geometryProbeScript(points))
      : [];
  return { snapshot, points, results };
}

function emitStorySwitchInPage({
  id,
  mergedGlobals,
  forceRemount,
}: {
  readonly id: string;
  readonly mergedGlobals: Record<string, string>;
  readonly forceRemount: boolean;
}): boolean {
  const readObj = (target: unknown, key: string): object | null => {
    if (typeof target !== 'object' || target === null) return null;
    const value: unknown = Reflect.get(target, key);
    return typeof value === 'object' && value !== null ? value : null;
  };
  const preview = readObj(window, '__STORYBOOK_PREVIEW__');
  const channel = readObj(preview, 'channel');
  const userGlobals = readObj(
    readObj(preview, 'storyStoreValue'),
    'userGlobals'
  );
  if (!channel || !userGlobals) return false;
  const emit: unknown = Reflect.get(channel, 'emit');
  const update: unknown = Reflect.get(userGlobals, 'update');
  if (typeof emit !== 'function' || typeof update !== 'function') return false;
  const root = document.getElementById('storybook-root');
  if (root) {
    root.removeAttribute('data-story-ready');
    root.removeAttribute('data-story-completed-id');
    root.removeAttribute('data-story-status');
    root.removeAttribute('data-story-error');
  }
  Reflect.apply(update, userGlobals, [mergedGlobals]);
  const event = forceRemount ? 'forceRemount' : 'setCurrentStory';
  Reflect.apply(emit, channel, [
    event,
    forceRemount ? { storyId: id } : { storyId: id, viewMode: 'story' },
  ]);
  return true;
}

async function loadStoryIntoHandle(
  options: CaptureStoryOptions
): Promise<void> {
  const { handle, url, storyId, globals } = options;
  const switched = handle.loaded
    ? await handle.page.evaluate(emitStorySwitchInPage, {
        id: storyId,
        mergedGlobals: { ...BASE_STORY_GLOBALS, ...globals },
        forceRemount: handle.currentStoryId === storyId,
      })
    : false;
  if (!switched) {
    const response = await handle.page.goto(url, {
      waitUntil: 'domcontentloaded',
    });
    if (response && !response.ok()) {
      throw new Error(`HTTP ${String(response.status())} loading ${url}`);
    }
    handle.loaded = true;
    handle.fontsReady = false;
  }
}

async function capturePng(handle: WorkerPageHandle): Promise<Buffer> {
  if (handle.cdp) {
    const raw: unknown = await handle.cdp
      .send('Page.captureScreenshot', { format: 'png' })
      .catch(() => null);
    if (typeof raw === 'object' && raw !== null) {
      const data: unknown = Reflect.get(raw, 'data');
      if (typeof data === 'string' && data.length > 0) {
        return Buffer.from(data, 'base64');
      }
    }
  }
  return handle.page.screenshot({ type: 'png', animations: 'disabled' });
}

export type CaptureStoryOptions = {
  readonly handle: WorkerPageHandle;
  readonly url: string;
  readonly storyId: string;
  readonly globals: Readonly<Record<string, string>>;
  readonly width: number;
  readonly height: number;
  readonly now: () => number;
};

export type CapturedStoryFrame = {
  readonly png: Buffer;
  readonly domBundle: BrowserStage1DomBundle;
  readonly geometrySnapshot: GeometrySnapshot;
  readonly probePoints: readonly ProbePoint[];
  readonly probeResults: readonly string[];
  readonly a11yFailures: readonly ActFailure[];
  readonly runtimeSignals: RuntimeSignals;
  readonly navMs: number;
  readonly readyMs: number;
  readonly fontsMs: number;
  readonly domMs: number;
  readonly geometryMs: number;
  readonly screenshotMs: number;
};

async function prepareCapture(options: CaptureStoryOptions): Promise<void> {
  const { handle, width, height } = options;
  handle.pageErrors.length = 0;
  handle.consoleErrors.length = 0;
  handle.failedRequests.length = 0;
  if (handle.viewport.width !== width || handle.viewport.height !== height) {
    await handle.page.setViewportSize({ width, height });
    handle.viewport.width = width;
    handle.viewport.height = height;
  }
}

export async function captureStoryFrame(
  options: CaptureStoryOptions
): Promise<CapturedStoryFrame> {
  const { handle, storyId, width, height, now } = options;
  await prepareCapture(options);
  const tNav = now();
  await loadStoryIntoHandle(options);
  const navMs = now() - tNav;
  const tReady = now();
  await waitForStoryReady(handle.page, storyId);
  handle.currentStoryId = storyId;
  const readyMs = now() - tReady;
  const tFonts = now();
  if (!handle.fontsReady) {
    await handle.page.evaluate(() => document.fonts.ready);
    handle.fontsReady = true;
  }
  const fontsMs = now() - tFonts;
  const tDom = now();
  const domBundle = await handle.page.evaluate<BrowserStage1DomBundle>(
    buildStage1DomProbeScript(width, height)
  );
  const a11yFailures = await runAuditTreeInPage(handle.page);
  const domMs = now() - tDom;
  const tGeom = now();
  const geometry = await collectGeometryInPage(handle.page);
  const geometryMs = now() - tGeom;
  const tShot = now();
  const png = await capturePng(handle);
  requireReady(await handle.page.evaluate(storyReadinessInPage, storyId));
  return {
    png,
    domBundle,
    geometrySnapshot: geometry.snapshot,
    probePoints: geometry.points,
    probeResults: geometry.results,
    a11yFailures,
    runtimeSignals: {
      pageErrors: [...handle.pageErrors],
      consoleErrors: [...handle.consoleErrors],
      failedRequests: [...handle.failedRequests],
      brokenImages: domBundle.brokenImages,
      brokenSvgs: domBundle.brokenSvgs,
      unloadedFonts: domBundle.unloadedFonts,
      visibleTextChunks: domBundle.visibleTextChunks,
    },
    navMs,
    readyMs,
    fontsMs,
    domMs,
    geometryMs,
    screenshotMs: now() - tShot,
  };
}
