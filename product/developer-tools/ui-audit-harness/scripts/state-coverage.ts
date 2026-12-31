// @io-wall-ok filesystem process clock

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceFiles,
  workspaceOwner,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import {
  closeWorkerPage,
  openWorkerPage,
  showStory,
  startStaticStorybook,
  type WorkerPageHandle,
} from '@product/experience-coverage-harness/browser-pool';
import { storyIframeUrl } from '@product/experience-coverage-harness/manifest';
import {
  collectScenarios,
  storyCatalog,
} from '@product/experience-coverage-harness/story-catalog';
import { isFeaturePackage } from '@product/ui-quality-shared/component-packages';
import * as z from 'zod';
import { type CoveredFunction, markExecuted } from '../src/executed-ranges';
import { renderSites } from '../src/render-sites';
import { stateCoverage } from '../src/state-coverage';
import { STATE_EXCLUSIONS } from '../src/state-exclusions';
import { auditSession, auditWorkers, runBrowsers } from './audit-session';
import {
  buildChecksStorybook,
  CHECKS_STORYBOOK,
  launchChecksBrowser,
} from './checks-storybook';

const root = findWorkspaceRoot(import.meta.dirname);
const workspaces = readWorkspaces(root).filter(
  (workspace) =>
    isFeaturePackage({
      name: workspace.name,
      tier: workspaceTier(workspace),
    }) &&
    workspaceCategory(workspace) === 'client' &&
    workspace.manifest['language'] === 'typescript'
);
const ownerOf = workspaceOwner(workspaces, root);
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
  --concurrency <n>     browsers (maximum 2)
  --out <file>          JSON report
`);
  process.exit(0);
}
using _session = auditSession(join(root, '.cache/storybook-audit'));
const concurrency = auditWorkers(values.concurrency, availableParallelism());
const directory = resolve(values['storybook-dir']);
const STORIES_PER_CONTEXT = 40;
const paths = values.path ?? [];
const inScope = (path: string) =>
  paths.length === 0 || paths.some((prefix) => path.startsWith(prefix));
const libraries = new Set(
  paths.flatMap((path) => {
    const owner = ownerOf(path);
    if (owner) return [owner.path];
    return workspaces
      .filter((workspace) => workspace.path.startsWith(path))
      .map((workspace) => workspace.path);
  })
);
if (values.build) await buildChecksStorybook(directory);

const scenarios = collectScenarios({
  stories: storyCatalog(
    JSON.parse(readFileSync(join(directory, 'index.json'), 'utf8'))
  ).filter((story) => {
    const owner = ownerOf(
      join('product/developer-tools/storybook-harness', story.importPath)
    );
    return (
      owner !== undefined && (paths.length === 0 || libraries.has(owner.path))
    );
  }),
  scope: 'all',
  ...(values.pattern ? { pattern: new RegExp(values.pattern) } : {}),
}).sort((a, b) => a.width - b.width || (a.key < b.key ? -1 : 1));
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
  { length: Math.ceil(scenarios.length / STORIES_PER_CONTEXT) },
  (_, at) =>
    scenarios.slice(at * STORIES_PER_CONTEXT, (at + 1) * STORIES_PER_CONTEXT)
).values();

try {
  await runBrowsers(
    Math.min(concurrency, Math.ceil(scenarios.length / STORIES_PER_CONTEXT)),
    launchChecksBrowser,
    async (browser) => {
      for (const batch of batches) await coverBatch(browser, batch);
    }
  );
} finally {
  server.stop();
}

const sourceMap = z.object({
  mappings: z.string(),
  sources: z.array(z.string()),
});

const sites = workspaceFiles(workspaces, 'src/**/*.tsx')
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
      map: sourceMap.parse(JSON.parse(readFileSync(`${path}.map`, 'utf8'))),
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
