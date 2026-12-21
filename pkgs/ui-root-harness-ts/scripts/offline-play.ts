// @io-wall-ok network filesystem process

import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { chromium, expect, type Page } from '@playwright/test';
import {
  rejectBrokenUpdate,
  verifyUpdate,
  waitForInstallation,
} from './offline-play-updates.ts';

const root = resolve(import.meta.dirname, '../../..');
const dist = join(root, 'apps/product-ts/dist');
const out = join(root, '.cache/offline-play');
mkdirSync(out, { recursive: true });
const mime: Record<string, string> = {
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
};
type Release = 'current' | 'broken' | 'next';
const fixture: { release: Release; disconnected: boolean; visits: number } = {
  release: 'current',
  disconnected: false,
  visits: 0,
};
function readAsset(file: string, release: Release) {
  const original = readFileSync(join(dist, file));
  if (file !== '/offline-play.js' || release === 'current') return original;
  const worker = original
    .toString()
    .replace('"version":"', '"version":"' + release + '-');
  return release === 'broken'
    ? worker.replace('"paths":[', '"paths":["/missing.js",')
    : worker;
}
const server = createServer((req, res) => {
  if (fixture.disconnected) {
    req.socket.destroy();
    return;
  }
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  const file = path === '/' || path === '/more' ? '/index.html' : path;
  if (file === '/index.html') fixture.visits++;
  if (
    file !== '/index.html' &&
    file !== '/offline-play.js' &&
    !/^\/(assets|sql-workers)\//.test(file)
  ) {
    res.writeHead(404).end();
    return;
  }
  const body = readAsset(file, fixture.release);
  res
    .writeHead(200, {
      'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    })
    .end(body);
});
const browser = await chromium.launch();
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const address = server.address();
if (address === null || typeof address === 'string') {
  throw new Error('offline play server must bind to a TCP address');
}
const base = `http://127.0.0.1:${address.port}`;
const viewport = { width: 420, height: 860 };
async function verifyDisconnected(page: Page) {
  const probeReached = await page.evaluate(async () =>
    fetch('/api/probe').then(
      () => true,
      () => false
    )
  );
  assert.equals(
    probeReached,
    false,
    'offline probe request must fail while disconnected'
  );
}
const capture = async (page: Page, name: string) => {
  await verifyDisconnected(page);
  const bodyText = await page.locator('body').innerText();
  assert.ok(
    !/You[’']re offline|You are offline|Solo play only|Your local game can continue|^Offline$/im.test(
      bodyText
    ),
    'offline banner copy must not appear during offline play'
  );
  await page.waitForTimeout(800);
  await page.screenshot({
    path: join(out, name + '.png'),
    animations: 'disabled',
  });
};
const exact = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).first();
async function board(page: Page, pairs: number) {
  await expect
    .poll(async () => {
      const text = await page.locator('body').innerText();
      return [
        text.match(/row [1-6]: Red circle/g)?.length,
        text.match(/row [1-6]: Yellow diamond/g)?.length,
        text.includes('Your turn.'),
      ];
    })
    .toEqual([pairs, pairs, true]);
}
function quickActionsFit(buttons: Element[]) {
  const first = buttons[0];
  if (!first || buttons.length !== 4 || first.clientWidth === 0) return false;
  return buttons.every((button) => {
    const lines = Array.from(button.lastElementChild?.children ?? []);
    return (
      button.clientWidth === first.clientWidth &&
      button.clientHeight === first.clientHeight &&
      lines.length === 2 &&
      lines.every((line) => {
        const style = getComputedStyle(line);
        return (
          line.clientWidth > 0 &&
          line.scrollWidth <= line.clientWidth &&
          style.whiteSpace === 'nowrap' &&
          Math.abs(line.clientHeight - parseFloat(style.lineHeight)) < 1
        );
      })
    );
  });
}

async function checkQuickActions(page: Page) {
  const cards = page.getByTestId(/^space-quick-action-/);
  await expect(cards).toHaveCount(4);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 390, viewport.width]) {
    await page.setViewportSize({ ...viewport, width });
    await expect.poll(() => cards.evaluateAll(quickActionsFit)).toBe(true);
  }
}

async function startGame(page: Page, game: 'bot' | 'puzzle') {
  await exact(page, 'New space').click();
  await expect(exact(page, 'Play now')).toBeVisible();
  await expect(page.getByText(/matchmaking/i)).toHaveCount(0);
  if (game === 'bot') await checkQuickActions(page);
  await capture(page, game + '-choices');
  if (game === 'bot') {
    await page.getByTestId('space-quick-action-connect-four-vs-bot').click();
    await exact(page, '4').click();
    await expect(exact(page, 'All moves')).toBeAttached();
    await board(page, 1);
    await capture(page, 'bot-reply');
  } else {
    await page.getByTestId('space-quick-action-sokoban-puzzle-library').click();
    await expect(page.getByText(/0 moves, 0 pushes/).first()).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByText(/1 move, 0 pushes/).first()).toBeVisible();
    await capture(page, 'first-step');
  }
}
async function verifyConnected(resumed: Page, before: number) {
  await resumed.goto(base + '/more');
  assert.equals(
    fixture.visits,
    before,
    'Reconnecting must still open the installed release locally'
  );
  const probeStatus = await resumed.evaluate(
    async () => (await fetch('/api/probe')).status
  );
  assert.equals(
    probeStatus,
    404,
    'reconnected probe request must reach local server with 404'
  );
  await expect(
    resumed.getByText(/Ready to play\. Your bots/).first()
  ).toBeVisible();
}
async function resumeGame(resumed: Page, game: 'bot' | 'puzzle') {
  if (game === 'bot') {
    await expect(exact(resumed, 'All moves')).toBeAttached();
    await board(resumed, 1);
    await resumed.waitForTimeout(900);
    await exact(resumed, '3').click();

    await board(resumed, 2);
    await capture(resumed, 'bot-resumed');
  } else {
    await expect(resumed.getByText(/1 move, 0 pushes/).first()).toBeVisible();
    await resumed.waitForTimeout(900);
    await resumed.keyboard.press('ArrowRight');
    await expect(exact(resumed, 'Next puzzle')).toBeVisible();
    await capture(resumed, 'solved');
    await exact(resumed, 'Next puzzle').click();
    await expect(exact(resumed, '2 of 4')).toBeVisible();
    await capture(resumed, 'next');
  }
}
async function scenario(game: 'bot' | 'puzzle') {
  fixture.disconnected = false;
  const context = await browser.newContext({
    viewport,
    recordVideo: { dir: out, size: viewport },
  });
  const errors: string[] = [];
  context.on('weberror', (e) => errors.push(e.error().message));
  const first = await context.newPage();
  await first.goto(base);
  await waitForInstallation(first);
  if (game === 'bot') await rejectBrokenUpdate(first, fixture);
  await first.close();
  fixture.disconnected = true;
  await context.setOffline(true);
  const reopen = async (url: string) => {
    const page = await context.newPage();
    const response = await page.goto(url);
    page.setDefaultTimeout(6500);
    assert.ok(
      response?.fromServiceWorker() === true,
      'reopened page must be served from the service worker'
    );
    await verifyDisconnected(page);
    return page;
  };
  const page = await reopen(base);
  await startGame(page, game);
  const url = page.url();
  await page.close();
  const resumed = await reopen(url);
  await resumeGame(resumed, game);
  fixture.disconnected = false;
  await context.setOffline(false);
  const before = fixture.visits;
  await verifyConnected(resumed, before);
  if (game === 'puzzle') await verifyUpdate(resumed, fixture);
  await context.close();
  assert.equals(
    errors.length,
    0,
    'offline play scenario must not emit page errors',
    { errors }
  );
  process.stdout.write(
    [
      game,
      'passed',
      await page.video()?.path(),
      await resumed.video()?.path(),
    ].join(' ') + '\n'
  );
}
try {
  await scenario('bot');
  await scenario('puzzle');
} finally {
  await browser.close();
  server.close();
}
