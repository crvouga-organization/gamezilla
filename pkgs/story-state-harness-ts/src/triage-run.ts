// @io-wall-ok filesystem clock
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {
  buildAuditTreeInitScript,
  captureStoryFrame,
  closeWorkerPage,
  ensureFreshPage,
  launchPinnedBrowser,
  openWorkerPage,
  startStaticStorybook,
} from '@pkgs/experience-coverage-harness-ts/browser-pool';
import { storyIframeUrl } from '@pkgs/experience-coverage-harness-ts/manifest';
import type { ScreenScenarioSpec } from '@pkgs/experience-coverage-harness-ts/scoring';
import {
  decodePixels,
  runStage1ForFrame,
} from '@pkgs/experience-coverage-harness-ts/screen-frame';
import {
  collectScenarios,
  storyCatalog,
} from '@pkgs/experience-coverage-harness-ts/story-catalog';
import {
  evaluateUxStructure,
  type UxFinding,
  uxPriority,
} from '@pkgs/ui-quality-shared-ts/ux-structure';
import { partition } from './partition';
import { storyDigests } from './story-digest';

export type TriageRow = {
  readonly key: string;
  readonly storyId: string;
  readonly title: string;
  readonly priority: number;
  readonly findings: readonly UxFinding[];
  readonly violations: readonly {
    rule: string;
    target: string;
    detail: string;
  }[];
  readonly error?: string;
};

export type TriageOptions = {
  readonly root: string;
  readonly directory: string;
  readonly out: string;
  readonly scope: 'screens' | 'all';
  readonly pattern: string | undefined;
  readonly concurrency: number;
  readonly images: boolean;
  readonly shard: readonly [number, number];
  readonly sharded: boolean;
  readonly chromePath: string | undefined;
};

export type TriageResult = {
  readonly rows: readonly TriageRow[];
  readonly reused: number;
  readonly seconds: number;
};

type Browser = Awaited<ReturnType<typeof launchPinnedBrowser>>;
type Handle = Awaited<ReturnType<typeof openWorkerPage>>;

type Run = {
  readonly options: TriageOptions;
  readonly out: string;
  readonly script: string;
  readonly baseUrl: string;
  readonly cachePaths: ReadonlyMap<string, string>;
  readonly rows: TriageRow[];
  reused: number;
};

const CHECKER_SOURCES = [
  'ui-quality-shared-ts/src',
  'a11y-shared-ts/src',
  'experience-coverage-harness-ts/src',
];

function scenariosOf(options: TriageOptions, index: unknown) {
  const [shard, shards] = options.shard;
  const sorted = collectScenarios({
    stories: storyCatalog(index),
    scope: options.scope,
    ...(options.pattern ? { pattern: new RegExp(options.pattern) } : {}),
  }).sort((a, b) => a.width - b.width || (a.key < b.key ? -1 : 1));
  return partition(sorted, shards)[shard - 1] ?? [];
}

function checkerOf(root: string): string {
  return Bun.SHA256.hash(
    CHECKER_SOURCES.flatMap((from) =>
      [...new Bun.Glob('*.ts').scanSync(join(root, 'pkgs', from))]
        .sort()
        .map((file) => readFileSync(join(root, 'pkgs', from, file), 'utf8'))
    ).join('\n'),
    'hex'
  );
}

function cachePathsOf(
  options: TriageOptions,
  index: unknown,
  scenarios: readonly ScreenScenarioSpec[]
): ReadonlyMap<string, string> {
  const digests = storyDigests(options.directory);
  const importPaths = new Map(
    storyCatalog(index).map((story) => [story.id, story.importPath])
  );
  const cacheDir = join(options.root, '.cache/ux-triage-cache');
  mkdirSync(cacheDir, { recursive: true });
  const checker = checkerOf(options.root);
  const paths = new Map<string, string>();
  for (const state of scenarios) {
    const story = digests.get(importPaths.get(state.storyId) ?? '');
    if (story !== undefined)
      paths.set(
        state.key,
        join(
          cacheDir,
          Bun.SHA256.hash([checker, story, state.key].join('\n'), 'hex')
        )
      );
  }
  return paths;
}

function recall(run: Run, state: ScreenScenarioSpec): TriageRow | undefined {
  const path = run.cachePaths.get(state.key);
  if (path === undefined || !existsSync(`${path}.json`)) return undefined;
  const { images } = run.options;
  if (images && !existsSync(`${path}.png`)) return undefined;
  if (images)
    copyFileSync(`${path}.png`, join(run.out, 'images', `${state.key}.png`));
  run.reused += 1;
  return JSON.parse(readFileSync(`${path}.json`, 'utf8'));
}

async function inspect(
  run: Run,
  state: ScreenScenarioSpec,
  handle: Handle
): Promise<TriageRow> {
  const frame = await captureStoryFrame({
    ...state,
    handle,
    url: storyIframeUrl(run.baseUrl, state),
    now: () => performance.now(),
  });
  handle.handled++;
  const findings = evaluateUxStructure(frame.structure);
  const pixels = await decodePixels(frame.png);
  const { violations } = runStage1ForFrame(state, frame, { pixels });
  const path = run.cachePaths.get(state.key);
  if (path !== undefined) await Bun.write(`${path}.png`, frame.png);
  if (run.options.images)
    await Bun.write(join(run.out, 'images', `${state.key}.png`), frame.png);
  const row = {
    key: state.key,
    storyId: state.storyId,
    title: state.title,
    priority: uxPriority(findings) + violations.length * 10,
    findings,
    violations: violations.map(({ rule, target, detail }) => ({
      rule,
      target,
      detail,
    })),
  };
  if (path !== undefined) await Bun.write(`${path}.json`, JSON.stringify(row));
  return row;
}

function failedRow(state: ScreenScenarioSpec, error: unknown): TriageRow {
  return {
    key: state.key,
    storyId: state.storyId,
    title: state.title,
    priority: 100,
    findings: [],
    violations: [],
    error: Bun.stripANSI(String(error)).slice(0, 300),
  };
}

async function worker(
  run: Run,
  states: readonly ScreenScenarioSpec[]
): Promise<void> {
  const browser: Browser = await launchPinnedBrowser(run.options.chromePath);
  let handle = await openWorkerPage(browser, run.script);
  try {
    for (const state of states) {
      handle = await ensureFreshPage(browser, handle, run.script);
      try {
        run.rows.push(await inspect(run, state, handle));
      } catch (error) {
        run.rows.push(failedRow(state, error));
        handle = await ensureFreshPage(browser, handle, run.script, true);
      }
    }
  } finally {
    await closeWorkerPage(handle);
    await browser.close();
  }
}

export async function runTriage(options: TriageOptions): Promise<TriageResult> {
  const out = resolve(options.out);
  mkdirSync(join(out, 'images'), { recursive: true });
  const index: unknown = JSON.parse(
    readFileSync(join(options.directory, 'index.json'), 'utf8')
  );
  const scenarios = scenariosOf(options, index);
  if (scenarios.length === 0)
    throw new Error('No stories match this selection');
  const started = performance.now();
  const server = startStaticStorybook(options.directory);
  try {
    const run: Run = {
      options,
      out,
      script: await buildAuditTreeInitScript(),
      baseUrl: server.baseUrl,
      cachePaths: cachePathsOf(options, index, scenarios),
      rows: [],
      reused: 0,
    };
    await triageAll(run, scenarios);
    return finish(run, started);
  } finally {
    server.stop();
  }
}

async function triageAll(
  run: Run,
  scenarios: readonly ScreenScenarioSpec[]
): Promise<void> {
  const pending: ScreenScenarioSpec[] = [];
  for (const state of scenarios) {
    const row = recall(run, state);
    if (row) run.rows.push(row);
    else pending.push(state);
  }
  if (pending.length === 0) return;
  const workers = Math.min(run.options.concurrency, pending.length);
  await Promise.all(
    partition(pending, workers).map((mine) => worker(run, mine))
  );
}

function finish(run: Run, started: number): TriageResult {
  const { rows, options } = run;
  rows.sort((a, b) => b.priority - a.priority || (a.key < b.key ? -1 : 1));
  const [shard] = options.shard;
  writeFileSync(
    join(run.out, `triage${options.sharded ? `-${String(shard)}` : ''}.json`),
    JSON.stringify(rows, null, 1)
  );
  return {
    rows,
    reused: run.reused,
    seconds: (performance.now() - started) / 1000,
  };
}
