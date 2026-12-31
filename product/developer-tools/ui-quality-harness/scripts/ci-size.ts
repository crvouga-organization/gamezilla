// @io-wall-ok filesystem clock process
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  parseUiQualityManifest,
  type UiQualityManifest,
} from '@product/experience-coverage-harness/manifest';
import type { ScreenScenarioSpec } from '@product/experience-coverage-harness/scoring';

import {
  type ExperienceRun,
  experiencePlan,
  experienceRun,
} from './experience-ci';

const RUNNERS_BEFORE_MEASURED_QUEUEING = 140;
const VERIFY_PR_PEAK_RUNNERS = 33;
const RELEASE_PEAK_RUNNERS = 3;
const SWEEP_CAPACITY =
  RUNNERS_BEFORE_MEASURED_QUEUEING -
  VERIFY_PR_PEAK_RUNNERS -
  RELEASE_PEAK_RUNNERS;
const HARD_MAX_SHARDS = 18;
const MIN_SCENARIOS_PER_SHARD = 120;
const LARGE_SWEEP_THRESHOLD = 1000;
const LARGE_SWEEP_MIN_SHARDS = 8;
const UNKNOWN_DEMAND = SWEEP_CAPACITY - LARGE_SWEEP_MIN_SHARDS;

export function checkedOutCommit() {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim();
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Invalid UI checkout');
  return commit;
}

export function storybookDigest(directory: string) {
  if (!lstatSync(directory).isDirectory())
    throw new Error('Invalid Storybook directory');
  const digest = createHash('sha256');
  const files = readdirSync(directory, {
    recursive: true,
    encoding: 'utf8',
  }).sort();
  if (!files.includes('index.json') || !files.includes('iframe.html'))
    throw new Error('Missing Storybook bundle');
  for (const file of files) {
    const path = join(directory, file);
    const stat = lstatSync(path);
    if (stat.isDirectory()) continue;
    if (!stat.isFile()) throw new Error('Invalid Storybook entry ' + file);
    const data = readFileSync(path);
    digest
      .update(JSON.stringify([file.replaceAll('\\', '/'), data.length]))
      .update(data);
  }
  return digest.digest('hex');
}

export function readPrepared(path: string) {
  const bytes = readFileSync(path);
  const manifest = parseUiQualityManifest(bytes.toString('utf8'));
  const manifestDigest = createHash('sha256').update(bytes).digest('hex');
  return { ...manifest, manifestDigest };
}

export function verifyCapture(
  manifest: Pick<UiQualityManifest, 'commit' | 'bundleDigest'>,
  directory: string
) {
  if (
    manifest.commit !== checkedOutCommit() ||
    manifest.bundleDigest !== storybookDigest(directory)
  )
    throw new Error('UI capture inputs changed after preparation');
}

export function identifyBundle(directory: string) {
  return {
    commit: checkedOutCommit(),
    bundleDigest: storybookDigest(directory),
    generatedAt: new Date().toISOString(),
  };
}

type InventoryRow = Pick<
  ScreenScenarioSpec,
  'key' | 'storyId' | 'width' | 'height' | 'globals'
>;

function inventoryKeys(scenarios: readonly InventoryRow[]) {
  const rows = [...scenarios].sort((a, b) =>
    a.key < b.key ? -1 : a.key > b.key ? 1 : 0
  );
  if (
    !rows.length ||
    rows.some(
      ({ key, storyId }, i) =>
        !key.trim() || !storyId.trim() || key === rows[i - 1]?.key
    )
  )
    throw new Error('Invalid UI scenario inventory');
  return rows.map(({ key, storyId, width, height, globals }) => [
    key,
    storyId,
    width,
    height,
    Object.keys(globals)
      .sort()
      .map((name) => [name, globals[name]]),
  ]);
}

export function scenarioInventory(
  model: {
    readonly modelId: string;
    readonly revision: string;
    readonly commit: string;
    readonly manifestDigest: string;
  },
  scenarios: readonly InventoryRow[],
  experience?: ExperienceRun & {
    readonly bundle: string;
    readonly rows: readonly InventoryRow[];
    readonly all: readonly InventoryRow[];
  }
): string {
  if (
    !/^[a-f0-9]{40}$/.test(model.commit) ||
    !/^[a-f0-9]{64}$/.test(model.manifestDigest) ||
    !model.modelId.trim() ||
    !model.revision.trim()
  )
    throw new Error('Invalid UI scenario inventory');
  return createHash('sha256')
    .update(
      JSON.stringify([
        model.commit,
        model.manifestDigest,
        model.modelId,
        model.revision,
        inventoryKeys(scenarios),
        ...(experience
          ? [
              experience.policy,
              experience.seed,
              experience.bundle,
              inventoryKeys(experience.rows),
              inventoryKeys(experience.all),
            ]
          : []),
      ])
    )
    .digest('hex');
}

const MEAN_RUNNERS_BY_WORKFLOW: ReadonlyMap<string, number> = new Map([
  ['.github/workflows/factory-scope.yml', 0],
  ['.github/workflows/monitors.yml', 1],
  ['.github/workflows/ci-failure-issues.yml', 0],
  ['.github/workflows/pr-checks.yml', 0],
  ['.github/workflows/exploratory-testing.yml', 4],
  ['.github/workflows/regression-testing.yml', 1],
  ['.github/workflows/browser-contracts.yml', 3],
  ['.github/workflows/verify-pr.yml', 20],
  ['.github/workflows/ui-quality.yml', 12],
  ['dynamic/github-code-scanning/codeql', 1],
  ['.github/workflows/deploy.yml', 3],
]);

export function computeShardCount(options: {
  readonly scenarioCount: number;
  readonly requestedMax: number;
  readonly occupiedRunners: number;
}): number {
  const byWork = Math.max(
    1,
    Math.ceil(options.scenarioCount / MIN_SCENARIOS_PER_SHARD)
  );
  const byCapacity = Math.max(
    1,
    SWEEP_CAPACITY - Math.max(0, options.occupiedRunners)
  );
  const minShards =
    options.scenarioCount >= LARGE_SWEEP_THRESHOLD ? LARGE_SWEEP_MIN_SHARDS : 1;
  const effectiveCapacity = Math.max(minShards, byCapacity);
  const ceiling = Math.max(
    1,
    Math.min(HARD_MAX_SHARDS, options.requestedMax, effectiveCapacity)
  );
  return Math.max(1, Math.min(byWork, ceiling));
}

export function runWeight(run: unknown, ownRunId: string): number {
  if (typeof run !== 'object' || run === null) return 0;
  const id = 'id' in run ? String(run.id) : '';
  if (id === ownRunId) return 0;
  const path = 'path' in run && typeof run.path === 'string' ? run.path : '';
  return MEAN_RUNNERS_BY_WORKFLOW.get(path) ?? 4;
}

function validRun(run: unknown): boolean {
  if (
    typeof run !== 'object' ||
    run === null ||
    !('id' in run) ||
    !('path' in run)
  )
    return false;
  return (
    typeof run.id === 'number' &&
    Number.isSafeInteger(run.id) &&
    run.id > 0 &&
    typeof run.path === 'string' &&
    run.path.length > 0
  );
}

export function snapshotOccupancy(raw: string, ownRunId: string): number {
  const runs: unknown = JSON.parse(raw);
  if (!Array.isArray(runs) || runs.length > 40)
    throw new Error('Invalid demand snapshot');
  let occupied = 0;
  for (const run of runs) {
    if (!validRun(run)) throw new Error('Incomplete demand snapshot');
    occupied += runWeight(run, ownRunId);
  }
  return occupied;
}

function pageRuns(raw: string): readonly unknown[] {
  const page: unknown = JSON.parse(raw);
  if (
    typeof page === 'object' &&
    page !== null &&
    'workflow_runs' in page &&
    Array.isArray(page.workflow_runs)
  ) {
    return page.workflow_runs;
  }
  return [];
}

function estimateOccupiedRunners(
  repo: string,
  ownRunId: string,
  nowMs: number
): number {
  const since = encodeURIComponent(
    `>=${new Date(nowMs - 3_600_000).toISOString().slice(0, 19)}Z`
  );
  let occupied = 0;
  for (const status of ['queued', 'in_progress']) {
    const raw = execFileSync(
      'gh',
      [
        'api',
        `repos/${repo}/actions/runs?status=${status}&created=${since}&per_page=20`,
      ],
      { encoding: 'utf8', timeout: 4000 }
    );
    for (const run of pageRuns(raw)) occupied += runWeight(run, ownRunId);
  }
  return occupied;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      manifest: { type: 'string' },
      'max-shards': { type: 'string', default: '16' },
      'github-output': { type: 'string' },
      repo: { type: 'string', default: '' },
      'run-snapshot': { type: 'string' },
      'run-id': { type: 'string', default: '' },
    },
  });
  const manifestPath = values.manifest;
  if (!manifestPath) throw new Error('--manifest is required');
  const manifest = readPrepared(manifestPath);
  const requestedMax = Math.max(1, Number(values['max-shards']) || 16);
  let occupied = 0;
  if (values['run-snapshot']) {
    try {
      occupied = snapshotOccupancy(
        readFileSync(values['run-snapshot'], 'utf8'),
        values['run-id']
      );
    } catch {
      occupied = UNKNOWN_DEMAND;
    }
  } else if (values.repo && values['run-id']) {
    try {
      occupied = estimateOccupiedRunners(
        values.repo,
        values['run-id'],
        Date.now()
      );
    } catch {
      occupied = UNKNOWN_DEMAND;
    }
  }
  const count = computeShardCount({
    scenarioCount: manifest.scenarios.length,
    requestedMax,
    occupiedRunners: occupied,
  });
  const shards = Array.from({ length: count }, (_, index) => index + 1);
  if (values['github-output']) {
    const run = experienceRun();
    const plan =
      run &&
      experiencePlan(
        run,
        resolve(
          import.meta.dir,
          '../../storybook-harness/.cache/storybook/index.json'
        )
      );
    const experience = run &&
      plan && {
        ...run,
        bundle: manifest.bundleDigest,
        rows: plan.selected,
        all: plan.all,
      };
    appendFileSync(
      values['github-output'],
      `shards=${JSON.stringify(shards)}\nscenarios=${String(manifest.scenarios.length)}\ninventory=${scenarioInventory(manifest, manifest.scenarios, experience)}\n`
    );
  }
  process.stdout.write(
    `UI quality shards: ${String(count)} for ${String(manifest.scenarios.length)} scenarios (occupied=${String(occupied)})\n`
  );
}
