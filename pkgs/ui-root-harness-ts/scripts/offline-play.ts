// @io-wall-ok network filesystem process
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { chromium, expect, type Page } from '@playwright/test';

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
let brokenUpdate = false;
let nextRelease = false;
let disconnected = false;
let visits = 0;
const server = createServer((req, res) => {
  if (disconnected) {
    req.socket.destroy();
    return;
  }
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  const file = path === '/' || path === '/more' ? '/index.html' : path;
  if (file === '/index.html') visits++;
  if (
    file !== '/index.html' &&
    file !== '/offline-play.js' &&
    !/^\/(assets|sql-workers)\//.test(file)
  ) {
    res.writeHead(404).end();
    return;
  }
  const original = readFileSync(join(dist, file));
  const bytes =
    nextRelease && file === '/offline-play.js'
      ? original.toString().replace('"version":"', '"version":"next-')
      : original;
  const body =
    brokenUpdate && file === '/offline-play.js'
      ? bytes
          .toString()
          .replace('"version":"', '"version":"broken-')
          .replace('"paths":[', '"paths":["/missing.js",')
      : bytes;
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
assert(address && typeof address !== 'string');
const base = 'http://127.0.0.1:' + address.port;
const viewport = { width: 420, height: 860 };
async function verifyDisconnected(page: Page) {
  assert.equal(
    await page.evaluate(async () =>
      fetch('/api/probe').then(
        () => true,
        () => false
      )
    ),
    false
  );
}
const capture = async (page: Page, name: string) => {
  await verifyDisconnected(page);
  assert.doesNotMatch(
    await page.locator('body').innerText(),
    /You[’']re offline|You are offline|Solo play only|Your local game can continue|^Offline$/im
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
async function rejectBrokenUpdate(first: Page) {
  brokenUpdate = true;
  await first.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const rejected = new Promise<void>((resolve) => {
      registration.addEventListener(
        'updatefound',
        () => {
          const worker = registration.installing;
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'redundant') resolve();
          });
        },
        { once: true }
      );
    });
    await registration.update();
    await rejected;
  });
  brokenUpdate = false;
  assert.equal(
    await first.evaluate(async () =>
      (await caches.keys()).some((key) =>
        key.startsWith('offline-play-broken-')
      )
    ),
    false
  );
}
async function startGame(page: Page, game: 'bot' | 'puzzle') {
  await exact(page, 'New space').click();
  await expect(exact(page, 'Quick actions')).toBeVisible();
  await expect(page.getByText(/matchmaking/i)).toHaveCount(0);
  await capture(page, game + '-choices');
  if (game === 'bot') {
    await exact(page, 'Play Connect Four vs bots').click();
    await expect(exact(page, 'Start game')).toBeVisible();
    await capture(page, 'bot-setup');
    await exact(page, 'Start game').click();
    await exact(page, '4').click();
    await expect(exact(page, 'All moves')).toBeAttached();
    await board(page, 1);
    await capture(page, 'bot-reply');
  } else {
    await exact(page, 'Play Sokoban puzzles').click();
    await exact(page, 'Warehouse basics').click();
    await exact(page, 'Play First push').click();
    await expect(page.getByText(/Moves 0 · Pushes 0/).first()).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByText(/Moves 1 · Pushes 0/).first()).toBeVisible();
    await capture(page, 'first-step');
  }
}
async function verifyConnected(resumed: Page, before: number) {
  await resumed.goto(base + '/more');
  assert.equal(
    visits,
    before,
    'Reconnecting must still open the installed release locally'
  );
  assert.equal(
    await resumed.evaluate(async () => (await fetch('/api/probe')).status),
    404
  );
  await expect(
    resumed.getByText(/Ready to play\. Your bots/).first()
  ).toBeVisible();
}
async function verifyUpdate(page: Page) {
  nextRelease = true;
  await page.evaluate(async () =>
    (await navigator.serviceWorker.ready).update().then(() => undefined)
  );
  await page.waitForFunction(
    async () => !!(await navigator.serviceWorker.ready).waiting
  );
  const old = await page.evaluate(async () =>
    (await caches.keys()).filter((key) => key.startsWith('offline-play-'))
  );
  assert.equal(
    old.length,
    2,
    'Both releases must survive while the page is open'
  );
  await page.evaluate(async () =>
    (await navigator.serviceWorker.ready).waiting?.postMessage(
      'apply-game-update'
    )
  );
  await page.waitForFunction(async () => {
    const keys = (await caches.keys()).filter((key) =>
      key.startsWith('offline-play-')
    );
    return keys.length === 1 && keys[0]?.startsWith('offline-play-next-');
  });
  nextRelease = false;
}
async function scenario(game: 'bot' | 'puzzle') {
  disconnected = false;
  const context = await browser.newContext({
    viewport,
    recordVideo: { dir: out, size: viewport },
  });
  const errors: string[] = [];
  context.on('weberror', (e) => errors.push(e.error().message));
  const first = await context.newPage();
  await first.goto(base);
  await first.waitForFunction(() =>
    navigator.serviceWorker.controller?.scriptURL.endsWith('/offline-play.js')
  );
  if (game === 'bot') await rejectBrokenUpdate(first);
  await first.close();
  disconnected = true;
  await context.setOffline(true);
  const reopen = async (url: string) => {
    const page = await context.newPage();
    const response = await page.goto(url);
    page.setDefaultTimeout(6500);
    assert(response?.fromServiceWorker());
    await verifyDisconnected(page);
    return page;
  };
  const page = await reopen(base);
  await startGame(page, game);
  const url = page.url();
  await page.close();
  const resumed = await reopen(url);
  if (game === 'bot') {
    await expect(exact(resumed, 'All moves')).toBeAttached();
    await board(resumed, 1);
    await resumed.waitForTimeout(900);
    await exact(resumed, '3').click();

    await board(resumed, 2);
    await capture(resumed, 'bot-resumed');
  } else {
    await expect(resumed.getByText(/Moves 1 · Pushes 0/).first()).toBeVisible();
    await resumed.waitForTimeout(900);
    await resumed.keyboard.press('ArrowRight');
    await expect(exact(resumed, 'Next puzzle')).toBeVisible();
    await capture(resumed, 'solved');
    await exact(resumed, 'Next puzzle').click();
    await expect(exact(resumed, '2 of 4')).toBeVisible();
    await capture(resumed, 'next');
  }
  disconnected = false;
  await context.setOffline(false);
  const before = visits;
  await verifyConnected(resumed, before);
  if (game === 'puzzle') await verifyUpdate(resumed);
  await context.close();
  assert.deepEqual(errors, []);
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
