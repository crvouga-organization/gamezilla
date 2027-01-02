// @io-wall-ok environment network process
import { scriptLiteral } from '@platform/ui-shared/document-palette';
import {
  type LiveApp,
  type Problem,
  playGames,
  visitPlaces,
} from '../src/live-play.ts';
import { releaseTime, writeLine } from './cli-runtime.ts';

const SIZES = {
  phone: { width: 390, height: 844 },
  desktop: { width: 1440, height: 900 },
} as const;
const PARTS = { games: playGames, places: visitPlaces } as const;
const LIVE_WAIT_MS = 30_000;
const REPORT_WAIT_MS = 6000;
/** Keeps these visits out of the numbers that describe real people. */
const TELEMETRY = ['*/api/observability/*', '*/api/observatory-live/*'];
const REPORTS = '/api/bug-reports';

/** Runs before the app, and hears what the app's own crash reports hear. */
const HEAR_CRASHES = `(() => {
  const heard = [];
  Object.defineProperty(window, '__heardCrashes', { value: heard });
  const keep = (error) => {
    if (heard.length < 5)
      heard.push(String(error?.stack ?? error?.message ?? error).slice(0, 1500));
  };
  addEventListener('error', (event) => {
    if (event instanceof ErrorEvent && !/ResizeObserver/.test(event.message))
      keep(event.error ?? event.message);
  });
  addEventListener('unhandledrejection', (event) => keep(event.reason));
  document.addEventListener('product-crash', (event) => keep(event.detail));
})()`;
const CRASHES = 'JSON.stringify(window.__heardCrashes ?? [])';
const USABLE =
  "[...document.querySelectorAll('[data-testid]')].filter((e) => e.getBoundingClientRect().height > 0 && !e.disabled)";
const SHOWN = `JSON.stringify([...new Set(${USABLE}.map((e) => e.dataset.testid))])`;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? Reflect.get(value, key)
    : undefined;
}

function texts(value: unknown): readonly string[] {
  const list: unknown = JSON.parse(String(value));
  return Array.isArray(list) ? list.map(String) : [];
}

async function waitUntilLive(origin: string, commit: string): Promise<void> {
  const deadline = releaseTime.now() + LIVE_WAIT_MS;
  let live: unknown;
  while (releaseTime.now() < deadline) {
    const response = await fetch(`${origin}/release.json`, {
      cache: 'no-store',
      signal: releaseTime.timeout(5000),
    });
    live = response.ok ? field(await response.json(), 'commit') : undefined;
    if (live === commit) return;
    await releaseTime.sleep(1000);
  }
  // A newer release took over, which is as good a version to open.
  writeLine(`Opening ${String(live)}, which is live instead of ${commit}.`);
}

async function openBrowser(origin: string, size: keyof typeof SIZES) {
  const view = new Bun.WebView({
    ...SIZES[size],
    backend: {
      type: 'chrome',
      url: false,
      path: required('CHROME_PATH'),
      argv: ['--headless=new'],
    },
  });
  await view.navigate('about:blank');
  await view.cdp('Network.enable');
  await view.cdp('Network.setBlockedURLs', { urls: [...TELEMETRY] });
  await view.cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: HEAR_CRASHES,
  });
  let reported = 0;
  view.addEventListener('Network.responseReceived', (event) => {
    const response = field(field(event, 'data'), 'response');
    const status = Number(field(response, 'status'));
    if (String(field(response, 'url')).includes(REPORTS) && status < 300)
      reported += 1;
  });
  const app: LiveApp = {
    open: async () => {
      await view.navigate(`${origin}/`);
    },
    reload: async () => {
      await view.reload();
    },
    shown: async () => texts(await view.evaluate(SHOWN)),
    crashes: async () => texts(await view.evaluate(CRASHES)),
    choose: async (testId) =>
      (await view.evaluate(
        `(() => { const e = ${USABLE}.find((e) => e.dataset.testid === ${scriptLiteral(testId)}); e?.click(); return e !== undefined; })()`
      )) === true,
  };
  return { app, reports: () => reported, close: () => view.close() };
}

async function check(
  origin: string,
  size: keyof typeof SIZES,
  part: keyof typeof PARTS
) {
  const browser = await openBrowser(origin, size);
  const started = releaseTime.now();
  try {
    const { visits, problems } = await PARTS[part](browser.app, releaseTime);
    const crashed = problems.some(({ kind }) => kind === 'crash');
    const deadline = releaseTime.now() + REPORT_WAIT_MS;
    while (crashed && browser.reports() === 0 && releaseTime.now() < deadline)
      await releaseTime.sleep(200);
    writeLine(
      `${size} ${part}: ${String(visits.length)} visits in ${String(Math.round((releaseTime.now() - started) / 1000))} s, ${String(problems.length)} problems`
    );
    return problems.map((problem) => ({
      ...problem,
      visit: `${problem.visit} (${size})`,
      reported: problem.kind === 'crash' && browser.reports() > 0,
    }));
  } finally {
    browser.close();
  }
}

function describe({ visit, kind, detail }: Problem): string {
  return `${kind === 'crash' ? 'Crashed' : 'Stuck'} at ${visit}: ${detail}`;
}

if (import.meta.main) {
  const origin = `https://www.${required('PRODUCT_DOMAIN')}`;
  await waitUntilLive(origin, required('RELEASE_COMMIT'));
  const sizes = ['phone', 'desktop'] as const;
  const problems = (
    await Promise.all(
      sizes.flatMap((size) =>
        (['games', 'places'] as const).map((part) => check(origin, size, part))
      )
    )
  ).flat();
  for (const problem of problems) writeLine(describe(problem));
  // The app opens an issue for its own crashes, so this one only fails for
  // what nobody else reports.
  const unreported = problems.filter(({ reported }) => !reported);
  if (problems.length > unreported.length)
    writeLine('::warning::The app crashed and reported it. See the new issue.');
  if (unreported.length > 0) process.exitCode = 1;
}
