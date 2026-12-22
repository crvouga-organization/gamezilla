// @io-wall-ok filesystem process clock
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  closeWorkerPage,
  openWorkerPage,
  showStory,
  startStaticStorybook,
  type WorkerPageHandle,
} from '@pkgs/experience-coverage-harness-ts/browser-pool';
import { storyIframeUrl } from '@pkgs/experience-coverage-harness-ts/manifest';
import {
  collectScenarios,
  storyCatalog,
} from '@pkgs/experience-coverage-harness-ts/story-catalog';
import { type CoveredFunction, markExecuted } from '../src/executed-ranges';
import { renderSites } from '../src/render-sites';
import { stateCoverage } from '../src/state-coverage';
import { STATE_EXCLUSIONS } from '../src/state-exclusions';
import {
  buildChecksStorybook,
  CHECKS_STORYBOOK,
  launchChecksBrowser,
} from './checks-storybook';

const root = resolve(import.meta.dirname, '../../..');
const { values } = parseArgs({
  options: {
    'storybook-dir': {
      type: 'string',
      default: CHECKS_STORYBOOK,
    },
    out: { type: 'string', default: join(root, '.cache/state-coverage.json') },
    pattern: { type: 'string' },
    path: { type: 'string', multiple: true },
    concurrency: { type: 'string' },
    build: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});
if (values.help) {
  process.stdout.write(`Which UI states have no story?

Runs every libs story under V8 coverage and lists each design-system element in
product code that none of them drew. Exits 1 while any is left.

  --build               build the lean Storybook first
  --path <prefix>       only these files and the stories beside them; repeatable
  --pattern <regex>     only stories whose key matches
  --storybook-dir <dir> read, or build into, this directory
  --concurrency <n>     browsers
  --out <file>          JSON report
`);
  process.exit(0);
}
const directory = resolve(values['storybook-dir']);
const STORIES_PER_BROWSER = 40;
const paths = values.path ?? [];
const inScope = (path: string) =>
  paths.length === 0 || paths.some((prefix) => path.startsWith(prefix));
const libraryOf = (path: string) =>
  path
    .replace(/^(?:\.\.\/)+/, '')
    .split('/')
    .slice(0, 2)
    .join('/');
const libraries = new Set(paths.map(libraryOf));
if (values.build) await buildChecksStorybook(directory);

const scenarios = collectScenarios({
  stories: storyCatalog(
    JSON.parse(readFileSync(join(directory, 'index.json'), 'utf8'))
  ).filter(
    (story) =>
      story.importPath.includes('/libs/') &&
      (libraries.size === 0 || libraries.has(libraryOf(story.importPath)))
  ),
  scope: 'all',
  ...(values.pattern ? { pattern: new RegExp(values.pattern) } : {}),
}).sort((a, b) => a.width - b.width || (a.key < b.key ? -1 : 1));
const concurrency = Number(
  values.concurrency ?? Math.max(2, availableParallelism() - 2)
);
const started = performance.now();
const server = startStaticStorybook(directory);
const executed = new Map<string, Uint8Array>();
const failures: string[] = [];

function record(url: string, functions: readonly CoveredFunction[]) {
  const file = new URL(url).pathname.slice(1);
  const path = join(directory, file);
  if (!existsSync(`${path}.map`)) return;
  const marks =
    executed.get(file) ?? new Uint8Array(readFileSync(path, 'utf8').length);
  executed.set(file, marks);
  markExecuted(marks, functions);
}

type Browser = Awaited<ReturnType<typeof launchChecksBrowser>>;
type Scenario = (typeof scenarios)[number];

function sessionOf(handle: WorkerPageHandle) {
  if (!handle.cdp) throw new Error('State coverage needs a Chrome session');
  return handle.cdp;
}

async function openCoveredPage(browser: Browser): Promise<WorkerPageHandle> {
  const handle = await openWorkerPage(browser, '');
  const session = sessionOf(handle);
  await session.send('Profiler.enable');
  await session.send('Profiler.startPreciseCoverage', {
    callCount: true,
    detailed: true,
  });
  return handle;
}

async function collect(handle: WorkerPageHandle): Promise<void> {
  const { result } = await sessionOf(handle).send(
    'Profiler.takePreciseCoverage'
  );
  for (const { url, functions } of result)
    if (url.startsWith(server.baseUrl)) record(url, functions);
}

async function finish(handle: WorkerPageHandle): Promise<void> {
  await collect(handle);
  await closeWorkerPage(handle);
}

async function shows(
  handle: WorkerPageHandle,
  state: Scenario
): Promise<boolean> {
  if (handle.visited.has(state.storyId)) await collect(handle);
  require('node:fs').appendFileSync(join(root,'.cache/progress.log'), `${Date.now()} ${state.key} w${state.width}\n`);
  try {
    await showStory({
      ...state,
      handle,
      url: storyIframeUrl(server.baseUrl, state),
      now: () => performance.now(),
    });
    return true;
  } catch (error) {
    failures.push(`${state.key}: ${String(error).slice(0, 200)}`);
    return false;
  }
}

async function coverBatch(
  browser: Browser,
  batch: readonly Scenario[]
): Promise<void> {
  let handle = await openCoveredPage(browser);
  for (const state of batch) {
    if (await shows(handle, state)) continue;
    await finish(handle);
    handle = await openCoveredPage(browser);
  }
  await finish(handle);
}

const batches = Array.from(
  { length: Math.ceil(scenarios.length / STORIES_PER_BROWSER) },
  (_, at) => scenarios.slice(at * STORIES_PER_BROWSER, (at + 1) * STORIES_PER_BROWSER)
).values();

async function worker(): Promise<void> {
  for (const batch of batches) {
    const browser = await launchChecksBrowser();
    try {
      await coverBatch(browser, batch);
    } finally {
      await browser.close();
    }
  }
}

try {
  await Promise.all(Array.from({ length: concurrency }, worker));
} finally {
  server.stop();
}

const sites = [...new Bun.Glob('libs/*-client-ts/src/**/*.tsx').scanSync(root)]
  .filter(
    (path) => !/\.(?:stories|example|test)\.tsx$/.test(path) && inScope(path)
  )
  .sort()
  .flatMap((path) => renderSites(path, readFileSync(join(root, path), 'utf8')));
const report = stateCoverage({
  root,
  sites,
  chunks: [...executed].map(([file, marks]) => {
    const path = join(directory, file);
    return {
      path,
      code: readFileSync(path, 'utf8'),
      map: JSON.parse(readFileSync(`${path}.map`, 'utf8')),
      marks,
    };
  }),
  exclusions: Object.fromEntries(
    Object.entries(STATE_EXCLUSIONS).filter(([path]) => inScope(path))
  ),
});
mkdirSync(dirname(resolve(values.out)), { recursive: true });
writeFileSync(values.out, JSON.stringify({ ...report, failures }));

const byFile = Map.groupBy(report.missing, (site) => site.path);
for (const [path, open] of byFile) {
  process.stdout.write(`${path}${open[0]?.loaded ? '' : ' (no story)'}\n`);
  for (const site of open)
    process.stdout.write(
      `  ${site.line}:${site.column} ${site.component} in ${site.owner}\n`
    );
}
for (const failure of failures) process.stdout.write(`failed ${failure}\n`);
for (const path of report.staleExclusions)
  process.stdout.write(`exclusion no longer needed: ${path}\n`);
process.stdout.write(
  `${scenarios.length} stories in ${((performance.now() - started) / 1000).toFixed(0)}s: ${report.drawn} of ${report.sites} places that draw UI have a story, ${report.missing.length} do not, ${report.excluded.length} are excluded with a reason, ${failures.length} stories failed\n`
);
if (report.missing.length + failures.length + report.staleExclusions.length > 0)
  process.exitCode = 1;
