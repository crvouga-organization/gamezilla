import { afterAll, expect, test } from 'bun:test';
import type { Page } from '@playwright/test';
import {
  type BrowserStage1DomBundle,
  buildStage1DomProbeScript,
} from '@product/ui-quality-shared/browser-probes';
import { evaluateUxStructure } from '@product/ui-quality-shared/ux-structure';
import { launchPinnedBrowser } from '../src/browser-pool';
import { resolveChromeBinary } from '../src/chrome';
import {
  buildAuditTreeInitScript,
  runStructureInPage,
  waitForStillLayout,
} from '../src/page-audit';

const viewport = { width: 390, height: 844 };
const [browser, audit] = await Promise.all([
  launchPinnedBrowser(pinnedChrome()),
  buildAuditTreeInitScript(),
]);

function pinnedChrome(): string {
  const binary = resolveChromeBinary(process.env['BUN_CHROME_PATH']);
  if (!binary) throw new Error('Install the mise Chrome for Testing pin');
  return binary;
}

afterAll(() => browser.close());

async function onPage<T>(html: string, read: (page: Page) => Promise<T>) {
  const page = await browser.newPage({ viewport });
  try {
    await page.setContent(
      `<!doctype html><div id="storybook-root"><div data-screen="demo">${html}</div></div>`
    );
    return await read(page);
  } finally {
    await page.close();
  }
}

function rules(html: string): Promise<string[]> {
  return onPage(html, async (page) => {
    await page.evaluate(audit);
    const found = await runStructureInPage(page, viewport);
    return evaluateUxStructure(found).map((finding) => finding.rule);
  });
}

function overflowing(html: string): Promise<boolean> {
  return onPage(html, async (page) => {
    const found = await page.evaluate<BrowserStage1DomBundle>(
      buildStage1DomProbeScript(viewport.width, viewport.height)
    );
    return found.typographySamples.some((sample) => sample.overflowing);
  });
}

const solid = (name: string, state = '') =>
  `<button style="width:120px;height:48px" data-intent="primary" data-variant="solid" ${state}>${name}</button>`;

test('a choice that is switched on does not compete with the main action', async () => {
  const start = `<h1>Demo</h1>${solid('Start')}`;
  expect(await rules(start + solid('Medium', 'aria-pressed="true"'))).toEqual(
    []
  );
  expect(await rules(start + solid('Medium', 'aria-pressed="false"'))).toEqual([
    'competing-primary-actions',
  ]);
});

test('a title kept for screen readers names the screen', async () => {
  const title = (attribute: string) =>
    `<h1 style="position:absolute;width:1px;height:1px;overflow:hidden" ${attribute}>Demo</h1>`;
  expect(await rules(title(''))).toEqual([]);
  expect(await rules(title('aria-hidden="true"'))).toEqual([
    'screen-without-title',
  ]);
});

test('words inside a sentence are not a column edge', async () => {
  const column = (display: string) =>
    `<h1>Demo</h1><div data-component="ScreenColumn"><div style="position:relative;height:60px">
      <div style="position:absolute;left:16px;top:0">Settings</div>
      <span style="${display};position:relative;left:20px;top:30px">24</span>
    </div></div>`;
  expect(await rules(column('display:inline'))).toEqual([]);
  expect(await rules(column('display:block'))).toEqual(['near-miss-alignment']);
});

test('a label cut with an ellipsis stays inside its control', async () => {
  const label = (overflow: string) =>
    `<button style="width:120px"><p style="margin:0;white-space:nowrap;text-overflow:ellipsis;overflow:${overflow}"><span>a very long name that somebody made up</span></p></button>`;
  expect(await overflowing(label('hidden'))).toBe(false);
  expect(await overflowing(label('visible'))).toBe(true);
});

function growingRow(play: string): string {
  return `<style>@keyframes grow{from{height:64px}to{height:172px}}</style>
    <div id="row" style="animation:grow ${play}"></div>`;
}

test('the layout is read only after late rows take their real height', async () => {
  const [still, height] = await onPage(
    growingRow('200ms linear forwards'),
    async (page) => [
      await waitForStillLayout(page),
      await page.locator('#row').evaluate((row) => row.clientHeight),
    ]
  );
  expect(still).toBe(true);
  expect(height).toBe(172);
});

test('a layout that never rests does not hold the capture', async () => {
  const still = await onPage(
    growingRow('200ms linear infinite alternate'),
    waitForStillLayout
  );
  expect(still).toBe(false);
});

test('identical frames between height changes do not mean the layout is still', async () => {
  const still = await onPage(
    growingRow('2s steps(1, end) infinite alternate'),
    waitForStillLayout
  );
  expect(still).toBe(false);
});

test('paused layout changes and paint-only motion allow capture', async () => {
  const still = await onPage(
    growingRow('2s linear infinite paused') +
      '<style>@keyframes fade{from{opacity:0}to{opacity:1}}</style>' +
      '<div style="animation:fade 1s linear infinite">Loading</div>',
    waitForStillLayout
  );
  expect(still).toBe(true);
});
