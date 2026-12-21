// @io-wall-ok filesystem clock
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  closeWorkerPage,
  launchPinnedBrowser,
  openWorkerPage,
  showStory,
  startStaticStorybook,
} from '@pkgs/experience-coverage-harness-ts/browser-pool';
import {
  type CoveredFunction,
  markExecuted,
} from '@pkgs/experience-coverage-harness-ts/executed-ranges';
import { storyIframeUrl } from '@pkgs/experience-coverage-harness-ts/manifest';
import { renderSites } from '@pkgs/experience-coverage-harness-ts/render-sites';
import type { ScreenScenarioSpec } from '@pkgs/experience-coverage-harness-ts/scoring';
import {
  collectScenarios,
  storyCatalog,
} from '@pkgs/experience-coverage-harness-ts/story-catalog';
import { chunk, partition } from './partition';
import {
  type StateCoverage,
  type StateExclusions,
  stateCoverage,
} from './state-coverage';

const STORIES_PER_PAGE = 60;
const PROGRESS_EVERY = 500;
const MAX_BROWSERS = 64;

export type StateRunOptions = {
  readonly root: string;
  readonly directory: string;
  readonly out: string;
  readonly pattern: string | undefined;
  readonly paths: readonly string[];
  readonly concurrency: number;
  readonly chromePath: string | undefined;
  readonly exclusions: StateExclusions;
  readonly onProgress: (done: number, total: number) => void;
};

export type StateRunResult = {
  readonly report: StateCoverage;
  readonly failures: readonly string[];
  readonly stories: number;
  readonly seconds: number;
};

type Browser = Awaited<ReturnType<typeof launchPinnedBrowser>>;
type Handle = Awaited<ReturnType<typeof openWorkerPage>>;

type Run = {
  readonly options: StateRunOptions;
  readonly baseUrl: string;
  readonly executed: Map<string, Uint8Array>;
  readonly failures: string[];
  done: number;
  total: number;
};

function libraryOf(path: string): string {
  return path
    .replace(/^(?:\.\.\/)+/, '')
    .split('/')
    .slice(0, 2)
    .join('/');
}

function inScope(paths: readonly string[], path: string): boolean {
  return paths.length === 0 || paths.some((prefix) => path.startsWith(prefix));
}

function scenariosOf(options: StateRunOptions): ScreenScenarioSpec[] {
  const libraries = new Set(options.paths.map(libraryOf));
  return collectScenarios({
    stories: storyCatalog(
      JSON.parse(readFileSync(join(options.directory, 'index.json'), 'utf8'))
    ).filter(
      (story) =>
        story.importPath.includes('/libs/') &&
        (libraries.size === 0 || libraries.has(libraryOf(story.importPath)))
    ),
    scope: 'all',
    ...(options.pattern ? { pattern: new RegExp(options.pattern) } : {}),
  }).sort((a, b) => a.width - b.width || (a.key < b.key ? -1 : 1));
}

function record(run: Run, url: string, functions: readonly CoveredFunction[]) {
  const file = new URL(url).pathname.slice(1);
  const path = join(run.options.directory, file);
  if (!existsSync(`${path}.map`)) return;
  let marks = run.executed.get(file);
  if (!marks) {
    marks = new Uint8Array(readFileSync(path, 'utf8').length);
    run.executed.set(file, marks);
  }
  markExecuted(marks, functions);
}

async function collect(run: Run, handle: Handle): Promise<void> {
  const { cdp } = handle;
  if (!cdp) throw new Error('State coverage needs a Chrome session');
  const { result } = await cdp.send('Profiler.takePreciseCoverage');
  for (const { url, functions } of result)
    if (url.startsWith(run.baseUrl)) record(run, url, functions);
}

async function openProfiled(browser: Browser): Promise<Handle> {
  const handle = await openWorkerPage(browser, '');
  const { cdp } = handle;
  if (!cdp) throw new Error('State coverage needs a Chrome session');
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.startPreciseCoverage', {
    callCount: true,
    detailed: true,
  });
  return handle;
}

async function visit(
  run: Run,
  handle: Handle,
  state: ScreenScenarioSpec
): Promise<boolean> {
  run.done += 1;
  if (run.done % PROGRESS_EVERY === 0)
    run.options.onProgress(run.done, run.total);
  if (handle.visited.has(state.storyId)) await collect(run, handle);
  try {
    await showStory({
      ...state,
      handle,
      url: storyIframeUrl(run.baseUrl, state),
      now: () => performance.now(),
    });
    return true;
  } catch (error) {
    run.failures.push(`${state.key}: ${String(error).slice(0, 200)}`);
    return false;
  }
}

async function walkPage(
  run: Run,
  browser: Browser,
  states: readonly ScreenScenarioSpec[]
): Promise<readonly ScreenScenarioSpec[]> {
  const handle = await openProfiled(browser);
  let drawn = 0;
  for (const state of states) {
    drawn += 1;
    if (!(await visit(run, handle, state))) break;
  }
  await collect(run, handle);
  await closeWorkerPage(handle);
  return states.slice(drawn);
}

async function walkChunk(
  run: Run,
  browser: Browser,
  chunk: readonly ScreenScenarioSpec[]
): Promise<void> {
  let rest = chunk;
  for (const _state of chunk) {
    if (rest.length === 0) return;
    rest = await walkPage(run, browser, rest);
  }
}

async function worker(
  run: Run,
  chunks: readonly (readonly ScreenScenarioSpec[])[]
): Promise<void> {
  const browser = await launchPinnedBrowser(run.options.chromePath);
  try {
    for (const chunk of chunks) await walkChunk(run, browser, chunk);
  } finally {
    await browser.close();
  }
}

function sitesOf(options: StateRunOptions) {
  return [
    ...new Bun.Glob('libs/*-client-ts/src/**/*.tsx').scanSync(options.root),
  ]
    .filter(
      (path) =>
        !/\.(?:stories|example|test)\.tsx$/.test(path) &&
        inScope(options.paths, path)
    )
    .sort()
    .flatMap((path) =>
      renderSites(path, readFileSync(join(options.root, path), 'utf8'))
    );
}

function coverageOf(run: Run): StateCoverage {
  const { options } = run;
  return stateCoverage({
    root: options.root,
    sites: sitesOf(options),
    chunks: [...run.executed].map(([file, marks]) => {
      const path = join(options.directory, file);
      return {
        path,
        code: readFileSync(path, 'utf8'),
        map: JSON.parse(readFileSync(`${path}.map`, 'utf8')),
        marks,
      };
    }),
    exclusions: Object.fromEntries(
      Object.entries(options.exclusions).filter(([path]) =>
        inScope(options.paths, path)
      )
    ),
  });
}

export async function runStateCoverage(
  options: StateRunOptions
): Promise<StateRunResult> {
  assert.inRange(options.concurrency, 1, MAX_BROWSERS, 'browsers to run');
  const scenarios = scenariosOf(options);
  const started = performance.now();
  const server = startStaticStorybook(options.directory);
  const run: Run = {
    options,
    baseUrl: server.baseUrl,
    executed: new Map(),
    failures: [],
    done: 0,
    total: scenarios.length,
  };
  const chunks = chunk(scenarios, STORIES_PER_PAGE);
  try {
    await Promise.all(
      partition(chunks, options.concurrency).map((mine) => worker(run, mine))
    );
  } finally {
    server.stop();
  }
  const report = coverageOf(run);
  mkdirSync(dirname(resolve(options.out)), { recursive: true });
  writeFileSync(
    options.out,
    JSON.stringify({ ...report, failures: run.failures })
  );
  return {
    report,
    failures: run.failures,
    stories: scenarios.length,
    seconds: (performance.now() - started) / 1000,
  };
}
