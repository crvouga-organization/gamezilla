// @io-wall-ok filesystem process environment clock
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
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
import { stateCoverage } from '@pkgs/experience-coverage-harness-ts/state-coverage';
import {
  collectScenarios,
  storyCatalog,
} from '@pkgs/experience-coverage-harness-ts/story-catalog';
import { buildChecksStorybook, CHECKS_STORYBOOK } from './checks-storybook';
import { STATE_EXCLUSIONS } from './state-exclusions';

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
const STORIES_PER_PAGE = 60;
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
let cursor = 0;

function record(url: string, functions: readonly CoveredFunction[]) {
  const file = new URL(url).pathname.slice(1);
  const path = join(directory, file);
  if (!existsSync(`${path}.map`)) return;
  let marks = executed.get(file);
  if (!marks) {
    marks = new Uint8Array(readFileSync(path, 'utf8').length);
    executed.set(file, marks);
  }
  markExecuted(marks, functions);
}

async function worker() {
  const browser = await launchPinnedBrowser(process.env['BUN_CHROME_PATH']);
  try {
    while (cursor < scenarios.length) {
      const handle = await openWorkerPage(browser, '');
      const { cdp } = handle;
      if (!cdp) throw new Error('State coverage needs a Chrome session');
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.startPreciseCoverage', {
        callCount: true,
        detailed: true,
      });
      const collect = async () => {
        const { result } = await cdp.send('Profiler.takePreciseCoverage');
        for (const { url, functions } of result)
          if (url.startsWith(server.baseUrl)) record(url, functions);
      };
      for (let done = 0; done < STORIES_PER_PAGE; done++) {
        const state = scenarios[cursor++];
        if (!state) break;
        if (cursor % 500 === 0)
          process.stderr.write(`${cursor}/${scenarios.length}\n`);
        if (handle.visited.has(state.storyId)) await collect();
        try {
          await showStory({
            ...state,
            handle,
            url: storyIframeUrl(server.baseUrl, state),
            now: () => performance.now(),
          });
        } catch (error) {
          failures.push(`${state.key}: ${String(error).slice(0, 200)}`);
          break;
        }
      }
      await collect();
      await closeWorkerPage(handle);
    }
  } finally {
    await browser.close();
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
