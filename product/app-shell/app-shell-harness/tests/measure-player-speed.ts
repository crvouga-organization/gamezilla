// @io-wall-ok timers clock
import { assert } from '@platform/assert-shared/singleton';
import { type Browser, chromium, type Page } from '@playwright/test';
import { Handles } from '@product/test-ids-shared/handles';
import { budgetFailures, downloads, median, profiles } from './player-speed';
import { serveBuild } from './player-speed-site';

type Profile = (typeof profiles)[number];
const board = '[data-testid="game-session-board"]';
const pawn = (square: string) =>
  board + ' [data-piece="wp"][data-piece-square="' + square + '"]';
const bot = Handles.spaceMode('vs-bot');

async function prepare(page: Page, profile: Profile) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
  const throughput = profile.mbps * 125_000;
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: profile.latency,
    downloadThroughput: throughput,
    uploadThroughput: throughput,
  });
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(2_000);
    document.addEventListener(
      'feedback:app-usable',
      () => performance.mark('usable'),
      { once: true }
    );
    new PerformanceObserver((entries) => {
      for (const task of entries.getEntries()) {
        performance.measure('blocked', {
          start: task.startTime,
          duration: task.duration - 50,
        });
      }
    }).observe({ type: 'longtask', buffered: true });
  });
}

function painted(page: Page) {
  return page.evaluate(async () => {
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done()))
    );
    return Math.round(performance.now());
  });
}

async function tapToPaint(
  page: Page,
  tap: () => Promise<void>,
  target: string,
  above?: number
) {
  await page.evaluate(
    ({ target, above }) => {
      performance.clearMeasures('tap-to-paint');
      document.addEventListener(
        'pointerdown',
        async (event) => {
          const frame = () =>
            new Promise<number>((done) => requestAnimationFrame(done));
          for (let attempt = 0; attempt < 3600; attempt++) {
            await frame();
            const element = document.querySelector(target);
            if (!element?.checkVisibility({ visibilityProperty: true }))
              continue;
            if (
              above !== undefined &&
              element.getBoundingClientRect().y >= above
            )
              continue;
            await frame();
            performance.measure('tap-to-paint', { start: event.timeStamp });
            return;
          }
        },
        { once: true, capture: true }
      );
    },
    { target, above }
  );
  await tap();
  const result = await page.waitForFunction(
    () => performance.getEntriesByName('tap-to-paint')[0]?.duration ?? 0
  );
  return Math.round(await result.jsonValue());
}

async function readyBoard(page: Page, square: string) {
  await page.waitForFunction(
    (piece) =>
      document
        .querySelector('[data-testid="game-session-status"]')
        ?.textContent?.includes('Your turn.') &&
      !document
        .querySelector('[data-testid="game-session-versus"]')
        ?.checkVisibility() &&
      document.querySelector(
        '[data-testid="game-session-board"] [data-square="e2"][aria-disabled="false"]'
      ) &&
      document
        .querySelector(piece)
        ?.checkVisibility({ visibilityProperty: true }),
    pawn(square)
  );
  return painted(page);
}

async function visit(page: Page) {
  return page.evaluate(() => {
    function entry(name: string) {
      const found = performance.getEntriesByName(name)[0];
      if (!found) throw new Error('Missing timing ' + name);
      return found;
    }
    const scripts = performance
      .getEntriesByType('resource')
      .filter(
        (item) =>
          item instanceof PerformanceResourceTiming &&
          item.initiatorType === 'fetch' &&
          item.name.endsWith('.js')
      )
      .map((item) => item.name);
    return {
      repeatedScriptReads: scripts.length - new Set(scripts).size,
      fcp: Math.round(entry('first-contentful-paint').startTime),
      usable: Math.round(entry('usable').startTime),
      connect: Math.round(entry('db.connect').duration),
      migrate: Math.round(entry('db.migrate').duration),
      blocked: Math.round(
        performance
          .getEntriesByName('blocked')
          .reduce((n, e) => n + e.duration, 0)
      ),
    };
  });
}

async function play(page: Page) {
  const area = await page.locator(board).boundingBox();
  assert.defined(area, 'No board');
  const tap = (row: number) =>
    page.touchscreen.tap(
      area.x + (area.width * 4.5) / 8,
      area.y + (area.height * row) / 8
    );
  await tap(6.5);
  return tapToPaint(
    page,
    () => tap(4.5),
    pawn('e4'),
    area.y + (area.height * 6) / 8 - 1
  );
}

async function switchScreens(page: Page) {
  function switchTo(tab: string, target: string) {
    return tapToPaint(
      page,
      () => page.getByTestId(tab).tap(),
      '[data-testid="' + target + '"]'
    );
  }
  return {
    search: await switchTo('tab-search', 'search-input'),
    inbox: await switchTo('tab-notifications', 'permission-denial'),
    profile: await switchTo('tab-profile', 'profile-edit'),
    spaces: await switchTo('tab-spaces', 'space-start'),
  };
}

async function openBoard(page: Page, url: string) {
  await page.goto(url, { waitUntil: 'commit' });
  await page
    .locator('[data-fresh-landing-shell] [data-testid="space-start"]')
    .tap();
  await page.getByTestId(bot).waitFor();
  const games = await painted(page);
  await page.getByTestId(bot).tap();
  const start = page.getByTestId('game-session-start');
  await start.or(page.locator(board)).first().waitFor();
  if (await start.isVisible()) await start.tap();
  return { games, firstBoard: await readyBoard(page, 'e2') };
}

async function installed(page: Page) {
  await page.waitForFunction(
    () =>
      navigator.serviceWorker.controller?.scriptURL.endsWith(
        '/offline-play.js'
      ),
    undefined,
    { timeout: 60_000 }
  );
}

async function sample(browser: Browser, profile: Profile, directory: string) {
  const site = serveBuild(directory);
  const context = await browser.newContext({
    viewport: profile.viewport,
    isMobile: profile.name === 'phone',
    hasTouch: true,
    locale: 'en-US',
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(45_000);
    await prepare(page, profile);
    const { games, firstBoard } = await openBoard(page, site.url);
    const bytes = downloads(site.transfers);
    const largest = site.transfers
      .toSorted((a, b) => b.bytes - a.bytes)
      .slice(0, 10);
    const first = await visit(page);
    const move = await play(page);
    await readyBoard(page, 'e4');
    await installed(page);
    const installedBytes = downloads(site.transfers).total;
    await page.reload({ waitUntil: 'commit' });
    const returnBoard = await readyBoard(page, 'e4');
    const again = await visit(page);
    await page.goto(site.url);
    await page.getByTestId('space-start').waitFor();
    const tabs = await switchScreens(page);
    return {
      firstBoard,
      returnBoard,
      move,
      games,
      ...tabs,
      bytes: bytes.total,
      installedBytes,
      repeatedScriptReads: first.repeatedScriptReads,
      fcp: first.fcp,
      usable: first.usable,
      connect: first.connect,
      migrate: first.migrate,
      blocked: first.blocked,
      returnConnect: again.connect,
      returnMigrate: again.migrate,
      returnFcp: again.fcp,
      returnUsable: again.usable,
      ...Object.fromEntries(
        Object.entries(bytes).map(([key, value]) => ['bytes_' + key, value])
      ),
      largest,
    };
  } finally {
    await context.close();
    await site.stop();
  }
}

async function compareBuilds(
  browser: Browser,
  profile: Profile,
  builds: readonly string[]
) {
  const results = new Map<string, Record<string, number>[]>();
  for (let round = 0; round < 3; round++) {
    for (const build of round % 2 ? builds.toReversed() : builds) {
      const { largest, ...reading } = await sample(browser, profile, build);
      const rows = results.get(build) ?? [];
      rows.push(reading);
      results.set(build, rows);
      process.stdout.write(
        JSON.stringify({
          build,
          device: profile.name,
          round,
          reading,
          ...(round === 0 ? { largest } : {}),
        }) + '\n'
      );
    }
  }
  return results;
}

function summarize(rows: readonly Record<string, number>[]) {
  return Object.fromEntries(
    Object.keys(rows[0] ?? {}).map((key) => [
      key,
      median(rows.map((r) => r[key] ?? Number.NaN)),
    ])
  );
}

function reportProfile(
  profile: Profile,
  results: ReadonlyMap<string, Record<string, number>[]>,
  dist: string
) {
  const failures: string[] = [];
  for (const [build, rows] of results) {
    const report = summarize(rows);
    process.stdout.write(
      JSON.stringify({ build, device: profile.name, median: report }) + '\n'
    );
    if (build !== dist) continue;
    failures.push(
      ...budgetFailures(report, profile.limits).map(
        (key) => profile.name + ' ' + key
      )
    );
  }
  return failures;
}

async function measure(dist: string, baseline?: string) {
  const builds = baseline ? [baseline, dist] : [dist];
  assert.ok(baseline !== dist, 'Provide two different builds');
  for (const build of builds) {
    assert.ok(
      await Bun.file(build + '/index.html').exists(),
      'Build the web app in ' + build
    );
  }
  const executablePath = process.env['BUN_CHROME_PATH'];
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  const failures: string[] = [];
  try {
    for (const profile of profiles) {
      const results = await compareBuilds(browser, profile, builds);
      failures.push(...reportProfile(profile, results, dist));
    }
  } finally {
    await browser.close();
  }
  return failures;
}

const failures = await measure(
  process.env['PLAYER_SPEED_DIST'] ??
    import.meta.dir + '/../../../../apps/stack/dist',
  process.env['PLAYER_SPEED_BASELINE']
);
assert.ok(
  failures.length === 0,
  'Over player speed budgets: ' + failures.join(', ')
);
