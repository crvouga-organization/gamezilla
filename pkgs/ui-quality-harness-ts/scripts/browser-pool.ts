// @io-wall-ok filesystem network process
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import {
  geometryViolations,
  obstructionViolations,
  probePoints,
} from '@pkgs/a11y-shared-ts/geometry-audit';
import {
  GEOMETRY_COLLECT_SCRIPT,
  geometryProbeScript,
} from '@pkgs/a11y-shared-ts/geometry-script';
import type { GeometrySnapshot } from '@pkgs/a11y-shared-ts/geometry-snapshot';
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
import type { DomElementBox } from '../src/feedback';
import type { LayoutViolation } from '../src/report';

const READY_TIMEOUT_MS = 15_000;
const PAGE_RECYCLE_INTERVAL = 150;

const BASE_STORY_GLOBALS: Readonly<Record<string, string>> = {
  theme: 'dark',
  spaceGame: 'light-cycles',
  spaceViewpoint: 'host',
  minimizedSpace: 'none',
  safeArea: 'none',
  motion: 'reduced',
  timeStep: '0',
};

const DOM_ELEMENT_SELECTOR = [
  '[data-component]',
  'button',
  'a[href]',
  'h1, h2, h3, h4',
  'input, select, textarea',
  '[role="button"], [role="tab"], [role="menuitem"], [role="dialog"], [role="navigation"], [role="alert"], [role="group"]',
  'header, nav, footer, section, img, canvas',
].join(', ');

export type WorkerPageHandle = {
  readonly page: Page;
  readonly cdp: CDPSession | null;
  readonly viewport: { width: number; height: number };
  readonly pageErrors: string[];
  loaded: boolean;
  fontsReady: boolean;
  currentStoryId: string | null;
  handled: number;
};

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

function cacheHeaderForPath(pathname: string): string {
  if (
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/sb-common-assets/')
  ) {
    return 'public, max-age=31536000, immutable';
  }
  return 'no-cache';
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
      if (!(await file.exists())) {
        return new Response('Not found', { status: 404 });
      }
      return new Response(file, {
        headers: { 'Cache-Control': cacheHeaderForPath(pathname) },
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

const PLAY_INPUT_BINDING = '__playInput__';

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
    if (typeof key !== 'string') continue;
    if (press === 'press' || press === 'down' || press === 'up') {
      await page.keyboard[press](key);
    }
  }
}

async function dispatchPlayInput(page: Page, input: unknown): Promise<void> {
  if (typeof input !== 'object' || input === null) return;
  const kind: unknown = Reflect.get(input, 'kind');
  if (kind === 'click') await dispatchPlayClick(page, input);
  else if (kind === 'keys') await dispatchPlayKeys(page, input);
}

async function attachPlayInputBridge(context: BrowserContext): Promise<void> {
  await context.exposeBinding(
    PLAY_INPUT_BINDING,
    async ({ page }, input: unknown) => {
      await dispatchPlayInput(page, input);
    }
  );
}

export async function openWorkerPage(
  browser: Browser
): Promise<WorkerPageHandle> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  await attachPlayInputBridge(context);
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('data:') || url.startsWith('blob:')) {
      return route.continue();
    }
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
  return openWorkerPage(browser);
}

export async function waitForStoryReady(page: Page): Promise<void> {
  const handle = await page.waitForFunction(
    () => {
      const errDisplay = document.querySelector('.sb-errordisplay');
      if (
        errDisplay instanceof HTMLElement &&
        getComputedStyle(errDisplay).display !== 'none'
      ) {
        return {
          error:
            errDisplay.textContent?.trim().slice(0, 200) ||
            'Storybook error display visible',
        };
      }
      const root = document.getElementById('storybook-root');
      if (root?.getAttribute('data-story-status') === 'error') {
        return {
          error:
            root.getAttribute('data-story-error') ??
            'Storybook reported a render error',
        };
      }
      return (
        root?.getAttribute('data-story-ready') === 'true' && { error: null }
      );
    },
    undefined,
    { timeout: READY_TIMEOUT_MS }
  );
  const outcome: unknown = await handle.jsonValue();
  if (
    typeof outcome === 'object' &&
    outcome !== null &&
    'error' in outcome &&
    typeof outcome.error === 'string'
  ) {
    throw new Error(outcome.error);
  }
}

type DomCollectArgs = {
  readonly selector: string;
  readonly vw: number;
  readonly vh: number;
};

function collectDomInPage({
  selector,
  vw,
  vh,
}: DomCollectArgs): DomElementBox[] {
  const root = document.getElementById('storybook-root') ?? document.body;
  const maxArea = vw * vh * 0.85;
  const seen = new Set<string>();
  const boxes: DomElementBox[] = [];
  const dense = new WeakMap<Element, boolean>();
  function isDenseButton(el: Element): boolean {
    if (el.tagName !== 'BUTTON' || !el.parentElement) return false;
    const cached = dense.get(el.parentElement);
    if (cached !== undefined) return cached;
    const isDense =
      el.parentElement.querySelectorAll(':scope > button').length > 20;
    dense.set(el.parentElement, isDense);
    return isDense;
  }
  function visibleBounds(el: Element) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return null;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.round(rect.left));
    const y = Math.max(0, Math.round(rect.top));
    const width = Math.min(vw, Math.round(rect.right)) - x;
    const height = Math.min(vh, Math.round(rect.bottom)) - y;
    return width < 16 || height < 16 || width * height > maxArea
      ? null
      : { x, y, width, height };
  }
  function elementLabel(el: Element, fallback: string): string {
    const raw =
      el.getAttribute('aria-label') ??
      el.getAttribute('data-testid') ??
      el.textContent?.trim().replace(/\s+/g, ' ') ??
      '';
    return raw.slice(0, 48) || fallback;
  }
  for (const el of root.querySelectorAll(selector)) {
    if (isDenseButton(el)) continue;
    const bounds = visibleBounds(el);
    if (!bounds) continue;
    const key = `${String(bounds.x)},${String(bounds.y)},${String(bounds.width)},${String(bounds.height)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const component =
      el.getAttribute('data-component') ?? el.tagName.toLowerCase();
    boxes.push({
      label: elementLabel(el, component),
      component,
      role: el.getAttribute('role') ?? el.tagName.toLowerCase(),
      ...bounds,
    });
    if (boxes.length >= 120) break;
  }
  return boxes;
}

export async function collectDomElements(
  page: Page,
  viewport: { readonly width: number; readonly height: number }
): Promise<DomElementBox[]> {
  return page.evaluate(collectDomInPage, {
    selector: DOM_ELEMENT_SELECTOR,
    vw: viewport.width,
    vh: viewport.height,
  });
}

async function auditLayoutGeometry(page: Page): Promise<LayoutViolation[]> {
  const snapshot = await page.evaluate<GeometrySnapshot>(
    GEOMETRY_COLLECT_SCRIPT
  );
  const points = probePoints(snapshot);
  const tops =
    points.length > 0
      ? await page.evaluate<string[]>(geometryProbeScript(points))
      : [];
  const violations = [
    ...geometryViolations(snapshot),
    ...obstructionViolations(snapshot, points, tops),
  ];
  return violations.map((v) => ({
    rule: v.rule,
    target: v.target,
    detail: v.detail,
  }));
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
    root.removeAttribute('data-story-status');
    root.removeAttribute('data-story-error');
  }
  Reflect.apply(update, userGlobals, [mergedGlobals]);
  const event = forceRemount ? 'forceRemount' : 'setCurrentStory';
  const payload = forceRemount
    ? { storyId: id }
    : { storyId: id, viewMode: 'story' };
  Reflect.apply(emit, channel, [event, payload]);
  return true;
}

async function loadStoryIntoHandle(options: {
  readonly handle: WorkerPageHandle;
  readonly url: string;
  readonly storyId: string;
  readonly globals: Readonly<Record<string, string>>;
}): Promise<void> {
  const { handle, url, storyId, globals } = options;
  let switched = false;
  if (handle.loaded) {
    switched = await handle.page.evaluate(emitStorySwitchInPage, {
      id: storyId,
      mergedGlobals: { ...BASE_STORY_GLOBALS, ...globals },
      forceRemount: handle.currentStoryId === storyId,
    });
  }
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
  handle.currentStoryId = storyId;
}

async function captureCdpPng(cdp: CDPSession): Promise<Buffer | null> {
  const raw: unknown = await cdp
    .send('Page.captureScreenshot', { format: 'png' })
    .catch(() => null);
  if (typeof raw !== 'object' || raw === null) return null;
  const data: unknown = Reflect.get(raw, 'data');
  return typeof data === 'string' && data.length > 0
    ? Buffer.from(data, 'base64')
    : null;
}

async function capturePng(handle: WorkerPageHandle): Promise<Buffer> {
  if (handle.cdp) {
    const fast = await captureCdpPng(handle.cdp);
    if (fast) return fast;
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
  readonly domElements: readonly DomElementBox[];
  readonly layoutViolations: readonly LayoutViolation[];
  readonly navMs: number;
  readonly readyMs: number;
  readonly fontsMs: number;
  readonly domMs: number;
  readonly geometryMs: number;
  readonly screenshotMs: number;
};

export async function captureStoryFrame(
  options: CaptureStoryOptions
): Promise<CapturedStoryFrame> {
  const { handle, url, storyId, globals, width, height, now } = options;
  handle.pageErrors.length = 0;
  if (handle.viewport.width !== width || handle.viewport.height !== height) {
    await handle.page.setViewportSize({ width, height });
    handle.viewport.width = width;
    handle.viewport.height = height;
  }
  const tNav = now();
  await loadStoryIntoHandle({ handle, url, storyId, globals });
  const navMs = now() - tNav;
  const tReady = now();
  await waitForStoryReady(handle.page);
  const readyMs = now() - tReady;
  if (handle.pageErrors.length > 0) {
    throw new Error(`Page error: ${handle.pageErrors[0] ?? 'unknown'}`);
  }
  const tFonts = now();
  if (!handle.fontsReady) {
    await handle.page.evaluate(() => document.fonts.ready);
    handle.fontsReady = true;
  }
  const fontsMs = now() - tFonts;
  const tDom = now();
  const domElements = await collectDomElements(handle.page, { width, height });
  const domMs = now() - tDom;
  const tGeom = now();
  const layoutViolations = await auditLayoutGeometry(handle.page);
  const geometryMs = now() - tGeom;
  const tShot = now();
  const png = await capturePng(handle);
  return {
    png,
    domElements,
    layoutViolations,
    navMs,
    readyMs,
    fontsMs,
    domMs,
    geometryMs,
    screenshotMs: now() - tShot,
  };
}
