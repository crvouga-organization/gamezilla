// @io-wall-ok filesystem process clock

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
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import {
  captureStoryFrame,
  closeWorkerPage,
  ensureFreshPage,
  openWorkerPage,
  startStaticStorybook,
} from '@product/experience-coverage-harness/browser-pool';
import { storyIframeUrl } from '@product/experience-coverage-harness/manifest';
import { buildAuditTreeInitScript } from '@product/experience-coverage-harness/page-audit';
import type { ScreenScenarioSpec } from '@product/experience-coverage-harness/scoring';
import {
  decodePixels,
  runStage1ForFrame,
} from '@product/experience-coverage-harness/screen-frame';
import {
  collectScenarios,
  storyCatalog,
} from '@product/experience-coverage-harness/story-catalog';
import {
  evaluateUxStructure,
  UX_RULE_BASIS,
  type UxFinding,
  uxPriority,
} from '@product/ui-quality-shared/ux-structure';
import * as z from 'zod';
import { storyDigests } from '../src/story-digest';
import { auditSession, auditWorkers, runBrowsers } from './audit-session';
import {
  buildChecksStorybook,
  CHECKS_STORYBOOK,
  launchChecksBrowser,
} from './checks-storybook';

const root = findWorkspaceRoot(import.meta.dirname);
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
  --concurrency <n>     browsers (maximum 2)
  --storybook-dir <dir> read, or build into, this directory
  --out <dir>
`);
  process.exit(0);
}

const violation = z.object({
  rule: z.string(),
  target: z.string(),
  detail: z.string(),
});
const triageRow = z.object({
  key: z.string(),
  storyId: z.string(),
  title: z.string(),
  priority: z.number(),
  findings: z
    .array(
      violation.extend({
        rule: z.custom<UxFinding['rule']>(
          (value) =>
            typeof value === 'string' && Object.hasOwn(UX_RULE_BASIS, value)
        ),
        weight: z.number(),
      })
    )
    .readonly(),
  violations: z.array(violation).readonly(),
  error: z.string().optional(),
});
type TriageRow = z.infer<typeof triageRow>;

using _session = auditSession(join(root, '.cache/storybook-audit'));
const concurrency = auditWorkers(values.concurrency, availableParallelism());
const directory = resolve(values['storybook-dir']);
if (values.build) await buildChecksStorybook(directory);
const out = resolve(values.out);
mkdirSync(join(out, 'images'), { recursive: true });
const stories = storyCatalog(
  JSON.parse(readFileSync(join(directory, 'index.json'), 'utf8'))
);
const scenarios = collectScenarios({
  stories,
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
const started = performance.now();
const cacheDir = join(root, '.cache/ux-triage-cache');
mkdirSync(cacheDir, { recursive: true });
const digests = storyDigests(directory);
const importPaths = new Map(
  stories.map((story) => [story.id, story.importPath])
);
const checker = Bun.SHA256.hash(
  [
    'product/developer-tools/ui-quality-shared/src',
    'platform/ui/a11y-shared/src',
    'product/developer-tools/experience-coverage-harness/src',
  ]
    .flatMap((from) =>
      [...new Bun.Glob('*.ts').scanSync(join(root, from))]
        .sort()
        .map((file) => readFileSync(join(root, from, file), 'utf8'))
    )
    .join('\n'),
  'hex'
);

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
  const cached = triageRow.safeParse(
    JSON.parse(readFileSync(`${path}.json`, 'utf8'))
  );
  if (
    !cached.success ||
    cached.data.key !== state.key ||
    cached.data.storyId !== state.storyId
  )
    return undefined;
  if (values.images)
    copyFileSync(`${path}.png`, join(out, 'images', `${state.key}.png`));
  return cached.data;
}

const rows: TriageRow[] = [];

async function inspect(
  state: ScreenScenarioSpec,
  baseUrl: string,
  handle: Awaited<ReturnType<typeof openWorkerPage>>
): Promise<TriageRow> {
  const frame = await captureStoryFrame({
    ...state,
    handle,
    url: storyIframeUrl(baseUrl, state),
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
const reused = rows.length;
const queue = pending.values();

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
  browser: Awaited<ReturnType<typeof launchChecksBrowser>>,
  script: string,
  baseUrl: string
): Promise<void> {
  let handle = await openWorkerPage(browser, script);
  try {
    for (const state of queue) {
      handle = await ensureFreshPage(browser, handle, script);
      try {
        rows.push(await inspect(state, baseUrl, handle));
      } catch (error) {
        rows.push(failedRow(state, error));
        handle = await ensureFreshPage(browser, handle, script, true);
      }
    }
  } finally {
    await closeWorkerPage(handle);
  }
}
if (pending.length) {
  const script = await buildAuditTreeInitScript();
  const server = startStaticStorybook(directory);
  try {
    await runBrowsers(
      Math.min(concurrency, pending.length),
      launchChecksBrowser,
      (browser) => worker(browser, script, server.baseUrl)
    );
  } finally {
    server.stop();
  }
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
