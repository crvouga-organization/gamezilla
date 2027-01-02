// @io-wall-ok network filesystem process

import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { removeTree } from '@platform/fs-server/remove-tree';
import { chromium, expect, type Page } from '@playwright/test';
import {
  rejectBrokenUpdate,
  verifyUpdate,
  waitForInstallation,
} from './offline-play-updates.ts';

const root = resolve(import.meta.dirname, '../../../..');
const dist = join(root, 'apps/stack/dist');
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
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const address = server.address();
if (address === null || typeof address === 'string') {
  throw new Error('offline play server must bind to a TCP address');
}
const base = 'http://127.0.0.1:' + address.port;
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
function modeTilesFit(buttons: Element[], maxRight: number) {
  if (buttons.length === 0) return false;
  return buttons.every((button) => {
    const box = button.getBoundingClientRect();
    return (
      box.width > 0 &&
      box.height >= 44 &&
      box.right <= maxRight + 1 &&
      button.scrollWidth <= button.clientWidth + 1
    );
  });
}

async function checkModeTiles(page: Page) {
  const tiles = page.locator('[data-testid="space-modes"] button[data-mode]');
  await expect(page.getByTestId('space-mode-vs-bot')).toBeVisible();
  await expect(page.getByTestId('space-mode-puzzle-library')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 390, viewport.width]) {
    await page.setViewportSize({ ...viewport, width });
    await expect.poll(() => tiles.evaluateAll(modeTilesFit, width)).toBe(true);
  }
}

async function selectModeGame(page: Page, family: string) {
  const select = page.getByTestId('space-game-select');
  await expect(select).toBeVisible();
  if ((await select.getAttribute('data-target')) === family) return;
  await select.click();
  await page.getByTestId(`space-game-option-${family}`).click();
  await expect(select).toHaveAttribute('data-target', family);
}

async function startGame(page: Page, game: 'bot' | 'puzzle') {
  await exact(page, 'New space').click();
  await expect(page.getByTestId('space-modes')).toBeVisible();
  await expect(page.getByText(/Find a match|matchmaking/i)).toHaveCount(0);
  if (game === 'bot') await checkModeTiles(page);
  await capture(page, game + '-choices');
  if (game === 'bot') {
    await page.getByTestId('space-mode-vs-bot').click();
    await selectModeGame(page, 'connect-four');
    await page.getByTestId('game-session-start').click();
    await page.getByTestId('game-session-board-column-4').tap();
    await expect(page.getByTestId('board-moves')).toBeVisible();
    await board(page, 1);
    await capture(page, 'bot-reply');
  } else {
    await page.getByTestId('space-mode-puzzle-library').click();
    await selectModeGame(page, 'sokoban');
    await page
      .getByTestId('content-bundled-bundled:sokoban:sokoban-starter')
      .click();
    await page.getByTestId('content-pack-next').click();
    const start = page.getByTestId('content-start-attempt');
    await expect(start.or(page.getByTestId('content-attempt'))).toBeVisible();
    if (await start.isVisible()) {
      await start.click();
      await page.getByTestId('content-continue-attempt').click();
    }
    await expect(page.getByTestId('sokoban-counts')).toHaveAttribute(
      'data-moves',
      '0'
    );
    await page.getByTestId('sokoban-board').press('ArrowRight');
    await expect(page.getByTestId('sokoban-counts')).toHaveAttribute(
      'data-moves',
      '1'
    );
    await expect(
      page.getByTestId('content-position-save-status')
    ).toContainText('Progress saved on this device.');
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
async function searchAndGoBack(page: Page) {
  const home = page.url();
  await page.getByTestId('tab-search').tap();
  const input = page.getByTestId('search-input').locator('input');
  await input.fill('local');
  await page.setViewportSize({ width: 390, height: 439 });
  await expect(input).toBeInViewport({ ratio: 1 });
  await expect(input).toHaveValue('local');
  await page.setViewportSize(viewport);
  await page.goBack();
  await expect(page).toHaveURL(home);
  await expect(page.getByTestId('space-start')).toBeVisible();
}

async function resumeAndRotateBoard(page: Page) {
  const session = await page.context().newCDPSession(page);
  const space = page.url();
  await session.send('Page.setWebLifecycleState', { state: 'frozen' });
  await session.send('Page.setWebLifecycleState', { state: 'active' });
  await expect(page).toHaveURL(space);
  await board(page, 1);
  const insets = { bottom: 21, left: 44, right: 44, top: 0 };
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await page.setViewportSize({ width: 844, height: 390 });
  const column = page.getByTestId('game-session-board-column-4');
  await expect
    .poll(async () => {
      const box = await column.boundingBox();
      return (
        box !== null &&
        box.height > 0 &&
        box.y + box.height <= 390 - insets.bottom
      );
    })
    .toBe(true);
  await board(page, 1);
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets: {} });
  await page.setViewportSize(viewport);
  await session.detach();
}

async function resumeGame(resumed: Page, game: 'bot' | 'puzzle') {
  if (game === 'bot') {
    await expect(resumed.getByTestId('board-moves')).toBeVisible();
    await board(resumed, 1);
    await resumeAndRotateBoard(resumed);
    await resumed.getByTestId('game-session-board-column-3').tap();

    await board(resumed, 2);
    await capture(resumed, 'bot-resumed');
    await resumed.getByTestId('play-bots-resign-now').click();
    await resumed.getByTestId('game-session-resign-confirm').click();
    await resumed
      .getByRole('button', { name: 'Game history', exact: true })
      .click();
    await expect(
      resumed.getByTestId('game-session-review-move-1')
    ).toHaveAccessibleName(/column 4/);
    await expect(
      resumed.getByTestId('game-session-review-move-3')
    ).toHaveAccessibleName(/column 3/);
    await resumed.getByTestId('game-session-history-stats').click();
    await expect(resumed.getByTestId('game-history-record')).toBeVisible();
    await capture(resumed, 'history');
  } else {
    await expect(resumed.getByTestId('sokoban-counts')).toHaveAttribute(
      'data-moves',
      '1'
    );
    await expect(resumed.getByTestId('sokoban-counts')).toHaveAttribute(
      'data-pushes',
      '0'
    );
    await resumed.getByTestId('sokoban-board').press('ArrowRight');
    await expect(resumed.getByTestId('puzzle-solved')).toBeVisible();
    await capture(resumed, 'solved');
    await resumed.getByRole('button', { name: /^Next puzzle/ }).click();
    await expect(resumed.getByTestId('content-attempt')).toHaveAttribute(
      'data-sourceid',
      /sokoban-starter-2:/
    );
    await capture(resumed, 'next');
  }
}
async function visit(
  profile: string,
  url: string,
  play: (page: Page) => Promise<void>
) {
  const context = await chromium.launchPersistentContext(profile, {
    viewport,
    isMobile: true,
    hasTouch: true,
    offline: fixture.disconnected,
    recordVideo: { dir: out, size: viewport },
  });
  const errors: string[] = [];
  context.on('requestfailed', (request) => {
    const path = new URL(request.url()).pathname;
    if (fixture.disconnected && path.startsWith('/sql-workers/'))
      errors.push(path);
  });
  context.on('weberror', (e) => errors.push(e.error().message));
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const response = await page.goto(url);
    if (fixture.disconnected) {
      page.setDefaultTimeout(6500);
      assert.ok(
        response?.fromServiceWorker() === true,
        'reopened page must be served from the service worker'
      );
      await verifyDisconnected(page);
    }
    await play(page);
    assert.equals(
      errors.length,
      0,
      'offline play scenario must not emit page errors',
      { errors }
    );
    return { url: page.url(), video: page.video() };
  } finally {
    await context.close();
  }
}

async function reviewSavedGame(page: Page) {
  await page.getByTestId('game-history-record').click();
  await expect(
    page.getByTestId('game-history-review-move-1')
  ).toHaveAccessibleName(/column 4/);
  await expect(
    page.getByTestId('game-history-review-move-3')
  ).toHaveAccessibleName(/column 3/);
  await capture(page, 'history-reopened');
}

async function reconnect(page: Page) {
  fixture.disconnected = false;
  await page.context().setOffline(false);
  await verifyConnected(page, fixture.visits);
}

async function scenario(game: 'bot' | 'puzzle') {
  const profile = mkdtempSync(join(out, game + '-'));
  try {
    fixture.disconnected = false;
    await visit(profile, base, async (first) => {
      await waitForInstallation(first);
      if (game === 'bot') {
        await searchAndGoBack(first);
        await rejectBrokenUpdate(first, fixture);
      }
    });
    fixture.disconnected = true;
    const started = await visit(profile, base, (page) => startGame(page, game));
    const resumed = await visit(profile, started.url, async (page) => {
      await resumeGame(page, game);
      if (game === 'puzzle') {
        await reconnect(page);
        await verifyUpdate(page, fixture);
      }
    });
    const videos = [await started.video?.path(), await resumed.video?.path()];
    if (game === 'bot') {
      const review = await visit(profile, resumed.url, async (page) => {
        await reviewSavedGame(page);
        await reconnect(page);
      });
      videos.push(await review.video?.path());
    }
    process.stdout.write([game, 'passed', ...videos].join(' ') + '\n');
  } finally {
    removeTree(profile);
  }
}
try {
  await scenario('bot');
  await scenario('puzzle');
} finally {
  server.close();
}
