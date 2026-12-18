// @io-wall-ok filesystem clock process
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { parseUiQualityManifest } from '../src/manifest';

const ACCOUNT_RUNNER_POOL = 20;
const RESERVE_SLOTS = 2;
const HARD_MAX_SHARDS = 18;
const MIN_SCENARIOS_PER_SHARD = 12;
const LARGE_SWEEP_THRESHOLD = 200;
const LARGE_SWEEP_MIN_SHARDS = 12;

const KNOWN_WORKFLOW_SLOTS: ReadonlyMap<string, number> = new Map([
  ['.github/workflows/factory-scope.yml', 0],
  ['.github/workflows/ci-watchdog.yml', 0],
  ['.github/workflows/ci-failure-issues.yml', 0],
  ['.github/workflows/security-alerts.yml', 0],
  ['.github/workflows/slo-watch.yml', 0],
  ['.github/workflows/verify-pr.yml', 1],
  ['.github/workflows/typecheck-cache.yml', 1],
  ['dynamic/github-code-scanning/codeql', 1],
  ['.github/workflows/deploy.yml', 2],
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
    ACCOUNT_RUNNER_POOL - RESERVE_SLOTS - Math.max(0, options.occupiedRunners)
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
  return KNOWN_WORKFLOW_SLOTS.get(path) ?? 4;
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
      'run-id': { type: 'string', default: '' },
    },
  });
  const manifestPath = values.manifest;
  if (!manifestPath) throw new Error('--manifest is required');
  const manifest = parseUiQualityManifest(readFileSync(manifestPath, 'utf8'));
  const requestedMax = Math.max(1, Number(values['max-shards']) || 16);
  let occupied = 0;
  if (values.repo && values['run-id']) {
    try {
      occupied = estimateOccupiedRunners(
        values.repo,
        values['run-id'],
        Date.now()
      );
    } catch {
      occupied = 2;
    }
  }
  const count = computeShardCount({
    scenarioCount: manifest.scenarios.length,
    requestedMax,
    occupiedRunners: occupied,
  });
  const shards = Array.from({ length: count }, (_, index) => index + 1);
  if (values['github-output']) {
    appendFileSync(
      values['github-output'],
      `shards=${JSON.stringify(shards)}\nscenarios=${String(manifest.scenarios.length)}\n`
    );
  }
  process.stdout.write(
    `UI quality shards: ${String(count)} for ${String(manifest.scenarios.length)} scenarios (occupied=${String(occupied)})\n`
  );
}
