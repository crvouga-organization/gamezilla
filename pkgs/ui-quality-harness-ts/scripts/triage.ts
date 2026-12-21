// @io-wall-ok filesystem process environment clock
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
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
import { storyDigests } from '@pkgs/experience-coverage-harness-ts/story-digest';
import {
  evaluateUxStructure,
  type UxFinding,
  uxPriority,
} from '@pkgs/ui-quality-shared-ts/ux-structure';
import { buildChecksStorybook, CHECKS_STORYBOOK } from './checks-storybook';

const root = resolve(import.meta.dirname, '../../..');
const { values } = parseArgs({
  options: {
    'storybook-dir': {
      type: 'string',
      default: CHECKS_STORYBOOK,
    },
    out: { type: 'string', default: join(root, '.cache/ux-triage') },
    scope: { type: 'string', default: 'screens' },
    pattern: { type: 'string' },
    concurrency: { type: 'string' },
    images: { type: 'boolean', default: false },
    shard: { type: 'string' },
    build: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});
if (values.help) {
  process.stdout.write(`Which screens need a look first?

Checks every screen against published UX guidelines and Stage 1, without the
CLIP model, and ranks them. A screen whose code has not changed is not rendered
again. Reads: triage.json, worst first.

  --build               build the lean Storybook first
  --scope screens|all   default screens
  --pattern <regex>     only stories whose key matches
  --images              keep a screenshot of each screen
  --shard <i/n>         one part of n
  --concurrency <n>     browsers
  --storybook-dir <dir> read, or build into, this directory
  --out <dir>
`);
  process.exit(0);
}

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

const directory = resolve(values['storybook-dir']);
if (values.build) await buildChecksStorybook(directory);
const out = resolve(values.out);
mkdirSync(join(out, 'images'), { recursive: true });
const scenarios = collectScenarios({
  stories: storyCatalog(
    JSON.parse(readFileSync(join(directory, 'index.json'), 'utf8'))
  ),
  scope: values.scope === 'all' ? 'all' : 'screens',
  ...(values.pattern ? { pattern: new RegExp(values.pattern) } : {}),
}).sort((a, b) => a.width - b.width || (a.key < b.key ? -1 : 1));
const [shard = 1, shards = 1] = (values.shard ?? '1/1').split('/').map(Number);
scenarios.splice(
  0,
  scenarios.length,
  ...scenarios.filter((_, i) => i % shards === shard - 1)
);
if (scenarios.length === 0) throw new Error('No stories match this selection');
const concurrency = Math.max(
  1,
  Number(values.concurrency ?? Math.max(2, availableParallelism() - 4))
);

const started = performance.now();
const cacheDir = join(root, '.cache/ux-triage-cache');
mkdirSync(cacheDir, { recursive: true });
const digests = storyDigests(directory);
const importPaths = new Map(
  storyCatalog(
    JSON.parse(readFileSync(join(directory, 'index.json'), 'utf8'))
  ).map((story) => [story.id, story.importPath])
);
const checker = Bun.SHA256.hash(
  [
    'ui-quality-shared-ts/src',
    'a11y-shared-ts/src',
    'experience-coverage-harness-ts/src',
  ]
    .flatMap((from) =>
      [...new Bun.Glob('*.ts').scanSync(join(root, 'pkgs', from))]
        .sort()
        .map((file) => readFileSync(join(root, 'pkgs', from, file), 'utf8'))
    )
    .join('\n'),
  'hex'
);
let reused = 0;

/** The same code, checked by the same rules at the same size, gives the same result. */
function cachePath(state: ScreenScenarioSpec): string | undefined {
  const story = digests.get(importPaths.get(state.storyId) ?? '');
  if (story === undefined) return undefined;
  return join(
    cacheDir,
    Bun.SHA256.hash([checker, story, state.key].join('\n'), 'hex')
  );
}

function recall(state: ScreenScenarioSpec): TriageRow | undefined {
  const path = cachePath(state);
  if (path === undefined || !existsSync(`${path}.json`)) return undefined;
  if (values.images && !existsSync(`${path}.png`)) return undefined;
  if (values.images)
    copyFileSync(`${path}.png`, join(out, 'images', `${state.key}.png`));
  reused++;
  return JSON.parse(readFileSync(`${path}.json`, 'utf8'));
}

const script = await buildAuditTreeInitScript();
const server = startStaticStorybook(directory);
const rows: TriageRow[] = [];
let cursor = 0;

async function inspect(
  state: ScreenScenarioSpec,
  handle: Awaited<ReturnType<typeof openWorkerPage>>
): Promise<TriageRow> {
  const frame = await captureStoryFrame({
    ...state,
    handle,
    url: storyIframeUrl(server.baseUrl, state),
    now: () => performance.now(),
  });
  handle.handled++;
  const findings = evaluateUxStructure(frame.structure);
  const pixels = await decodePixels(frame.png);
  const { violations } = runStage1ForFrame(state, frame, { pixels });
  const path = cachePath(state);
  if (path !== undefined) await Bun.write(`${path}.png`, frame.png);
  if (values.images)
    await Bun.write(join(out, 'images', `${state.key}.png`), frame.png);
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

const pending: ScreenScenarioSpec[] = [];
for (const state of scenarios) {
  const row = recall(state);
  if (row) rows.push(row);
  else pending.push(state);
}

async function worker() {
  const browser = await launchPinnedBrowser(process.env['BUN_CHROME_PATH']);
  let handle = await openWorkerPage(browser, script);
  try {
    for (;;) {
      const state = pending[cursor++];
      if (!state) return;
      handle = await ensureFreshPage(browser, handle, script);
      try {
        rows.push(await inspect(state, handle));
      } catch (error) {
        const reason = Bun.stripANSI(String(error)).slice(0, 300);
        rows.push({
          key: state.key,
          storyId: state.storyId,
          title: state.title,
          priority: 100,
          findings: [],
          violations: [],
          error: reason,
        });
        handle = await ensureFreshPage(browser, handle, script, true);
      }
    }
  } finally {
    await closeWorkerPage(handle);
    await browser.close();
  }
}
try {
  await Promise.all(
    Array.from({ length: Math.min(concurrency, pending.length) }, worker)
  );
} finally {
  server.stop();
}
rows.sort((a, b) => b.priority - a.priority || (a.key < b.key ? -1 : 1));
writeFileSync(
  join(out, `triage${values.shard ? '-' + String(shard) : ''}.json`),
  JSON.stringify(rows, null, 1)
);
const seconds = (performance.now() - started) / 1000;
const counts = new Map<string, number>();
for (const row of rows)
  for (const rule of new Set(
    [...row.findings, ...row.violations].map((finding) => finding.rule)
  ))
    counts.set(rule, (counts.get(rule) ?? 0) + 1);
process.stdout.write(
  `${rows.length} screens in ${seconds.toFixed(1)}s (${(rows.length / seconds).toFixed(1)}/s, ${concurrency} browsers), ${reused} unchanged, ${rows.filter((row) => row.error).length} errors\n${[
    ...counts,
  ]
    .sort((a, b) => b[1] - a[1])
    .map(([rule, count]) => `${String(count).padStart(5)} ${rule}`)
    .join('\n')}\n`
);
