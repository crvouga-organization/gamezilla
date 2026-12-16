// @io-wall-ok filesystem network process
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import {
  CHROME_FOR_TESTING_TOOL,
  chromeForTestingBinary,
} from '@pkgs/ui-testing-bun-webview-server-ts/chrome-for-testing';
import { type Browser, chromium, type Page } from '@playwright/test';
import type { DomElementBox } from '../src/feedback';

const READY_TIMEOUT_MS = 15_000;
const PAGE_RECYCLE_INTERVAL = 50;

const DOM_ELEMENT_SELECTOR = [
  '[data-component]',
  'button',
  'a[href]',
  'h1, h2, h3, h4',
  'input, select, textarea',
  '[role="button"], [role="tab"], [role="menuitem"], [role="dialog"], [role="navigation"], [role="alert"], [role="group"]',
  'header, nav, footer, section, img, canvas',
].join(', ');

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
      const target = resolve(
        root,
        `.${decodeURIComponent(new URL(request.url).pathname)}`
      );
      if (target !== root && !target.startsWith(`${root}${sep}`)) {
        return new Response('Forbidden', { status: 403 });
      }
      const file = Bun.file(
        target === root ? resolve(root, 'index.html') : target
      );
      if (!(await file.exists())) {
        return new Response('Not found', { status: 404 });
      }
      return new Response(file);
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

export async function openWorkerPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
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
  return page;
}

export async function ensureFreshPage(
  browser: Browser,
  current: Page,
  handledOnPage: number,
  viewport: { width: number; height: number }
): Promise<{ readonly page: Page; readonly handled: number }> {
  if (!current.isClosed() && handledOnPage < PAGE_RECYCLE_INTERVAL) {
    return { page: current, handled: handledOnPage };
  }
  await current
    .context()
    .close()
    .catch(() => undefined);
  viewport.width = 390;
  viewport.height = 844;
  return { page: await openWorkerPage(browser), handled: 0 };
}

export async function waitForStoryReady(page: Page): Promise<void> {
  const handle = await page.waitForFunction(
    () => {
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

export async function collectDomElements(
  page: Page,
  viewport: { readonly width: number; readonly height: number }
): Promise<DomElementBox[]> {
  return page.evaluate(
    ({ selector, vw, vh }) => {
      const root = document.getElementById('storybook-root') ?? document.body;
      const maxArea = vw * vh * 0.85;
      const seen = new Set<string>();
      const boxes: DomElementBox[] = [];
      function elementLabel(el: Element, component: string): string {
        const raw =
          el.getAttribute('aria-label') ??
          el.getAttribute('data-testid') ??
          el.textContent?.trim().replace(/\s+/g, ' ') ??
          '';
        return raw.slice(0, 48) || component;
      }
      function extractBox(el: Element): DomElementBox | null {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') {
          return null;
        }
        const rect = el.getBoundingClientRect();
        const x = Math.max(0, Math.round(rect.left));
        const y = Math.max(0, Math.round(rect.top));
        const width = Math.min(vw, Math.round(rect.right)) - x;
        const height = Math.min(vh, Math.round(rect.bottom)) - y;
        if (width < 16 || height < 16 || width * height > maxArea) return null;
        const dedup = `${String(x)},${String(y)},${String(width)},${String(height)}`;
        if (seen.has(dedup)) return null;
        seen.add(dedup);
        const component =
          el.getAttribute('data-component') ?? el.tagName.toLowerCase();
        return {
          label: elementLabel(el, component),
          component,
          role: el.getAttribute('role') ?? el.tagName.toLowerCase(),
          x,
          y,
          width,
          height,
        };
      }
      for (const el of root.querySelectorAll(selector)) {
        const box = extractBox(el);
        if (box) boxes.push(box);
        if (boxes.length >= 120) break;
      }
      return boxes;
    },
    { selector: DOM_ELEMENT_SELECTOR, vw: viewport.width, vh: viewport.height }
  );
}

export async function captureStoryFrame(options: {
  readonly page: Page;
  readonly url: string;
  readonly width: number;
  readonly height: number;
  readonly viewport: { width: number; height: number };
  readonly now: () => number;
}): Promise<{
  readonly png: Buffer;
  readonly domElements: readonly DomElementBox[];
  readonly navMs: number;
  readonly readyMs: number;
  readonly fontsMs: number;
  readonly domMs: number;
  readonly screenshotMs: number;
}> {
  const { page, url, width, height, viewport, now } = options;
  if (viewport.width !== width || viewport.height !== height) {
    await page.setViewportSize({ width, height });
    viewport.width = width;
    viewport.height = height;
  }
  const tNav = now();
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  const navMs = now() - tNav;
  if (response && !response.ok()) {
    throw new Error(`HTTP ${String(response.status())} loading ${url}`);
  }
  const tReady = now();
  await waitForStoryReady(page);
  const readyMs = now() - tReady;
  const tFonts = now();
  await page.evaluate(() => document.fonts.ready);
  const fontsMs = now() - tFonts;
  const tDom = now();
  const domElements = await collectDomElements(page, { width, height });
  const domMs = now() - tDom;
  const tShot = now();
  const png = await page.screenshot({ type: 'png', animations: 'disabled' });
  return {
    png,
    domElements,
    navMs,
    readyMs,
    fontsMs,
    domMs,
    screenshotMs: now() - tShot,
  };
}
