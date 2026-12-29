// @io-wall-ok clock environment process
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { killOrphanEsbuildServices } from '@platform/dev-owner-server/kill-orphan-esbuild';
import { memoryBudget } from '@platform/os-server/memory-budget';
import { memoryWorkerCeiling } from '@platform/os-server/test-concurrency';
import { captureAudit } from './audit-snapshot';
import { isString, objectOf } from './checked-shape';
import { ciStageTasks, deploymentTasks } from './ci-stage';
import { PR_DEADLINE_SECONDS } from './factory-limits';
import { readChecked } from './lint-package-inputs';
import { runLocalCommand } from './local-verify-command';
import {
  ciFilters,
  hostFilters,
  isDefaultHost,
  isHost,
  workspaceManifests,
} from './package-hosts';
import { turboRunArgs } from './planned-run-args';
import { type Change, localPrChanges, prChanges } from './pr-selection';
import { SECRETS_RANGE_ENV, secretsScanRange } from './secrets-scan-range';
import { solverSlots } from './solver-slots';
import { installTaskToolchains } from './task-toolchains';
import { finalExitCode } from './turbo-ci-budget';
import { MAIN_VERIFY_TASKS } from './turbo-ci-catalog';
import { planOrNull } from './turbo-ci-plan';
import { inGithubActions, runTurbo, startHeartbeat } from './turbo-ci-process';
import {
  applyPrThreadBudget,
  formatDurations,
  REPLAY_BUDGET_ENV,
  type RunMode,
  resolveCacheFlag,
  resolveRunMode,
  resolveUi,
  runModeFlags,
} from './turbo-ci-threads';
import { writePlatformCacheKey } from './turbo-platform-key';
import {
  prefetchRemoteHits,
  type RunPlan,
  restoreEveryHit,
} from './turbo-preflight';

export {
  MAIN_VERIFY_TASKS,
  RELEASE_JOURNEY_PARTS,
  RELEASE_JOURNEY_TASKS,
  STORYBOOK_GENERAL_PARTS,
  STORYBOOK_JOURNEY_PARTS,
  STORYBOOK_PARTS,
  STORYBOOK_TASKS,
} from './turbo-ci-catalog';
export {
  formatDurations,
  type PhaseDurations,
  REPLAY_BUDGET_ENV,
  type RunMode,
  resolveCacheFlag,
  resolveRunMode,
  resolveUi,
  runModeFlags,
} from './turbo-ci-threads';

import {
  RUN_DEADLINE_ENV,
  resolveRunDeadlineSeconds,
  slowCiRunner,
} from './verify-budget';
import { verifyCacheConcurrency } from './verify-cache-concurrency';
import {
  activeProfile,
  applyProfileEnv,
  suiteDeadlineSeconds,
  verifyAggregatorTasks,
} from './verify-profile';

const { apiUrl: TURBO_API, teamSlug: TURBO_TEAM } = readChecked(
  'turbo.json',
  objectOf({ remoteCache: objectOf({ apiUrl: isString, teamSlug: isString }) })
).remoteCache;
const REPO_ROOT = join(import.meta.dirname, '../../../..');

const CACHE_WORKERS = 16;

const inCi = (): boolean => inGithubActions() || process.env['CI'] === 'true';

export function hasRemoteCreds(env: NodeJS.ProcessEnv): boolean {
  return (env['TURBO_TOKEN']?.trim().length ?? 0) > 0;
}

export function defaultVerifyConcurrency(
  cpus: number,
  slots: number = solverSlots(process.env, cpus),
  budgetBytes: number = memoryBudget()
): number {
  return Math.min(Math.max(1, cpus - slots), memoryWorkerCeiling(budgetBytes));
}

function resolveConcurrency(): string {
  const fromEnv = process.env['TURBO_CONCURRENCY']?.trim();
  if (fromEnv !== undefined && fromEnv.length > 0) return fromEnv;
  const cpus = availableParallelism();
  if (process.env['VERIFY_CI_STAGE'] === 'pr') {
    const memorySlots =
      Math.floor(process.availableMemory() / (2 * 1024 ** 3)) - 1;
    return String(Math.max(1, Math.min(cpus, memorySlots)));
  }
  return String(defaultVerifyConcurrency(cpus));
}

export function turboChildEnv(
  source: NodeJS.ProcessEnv = process.env,
  args: readonly string[] = []
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    TURBO_TELEMETRY_DISABLED: '1',
    RAYON_NUM_THREADS: '1',
    VERIFY_LINT_THREADS: '1',
    GOMAXPROCS: '1',
    MODEL_VERIFY_CONCURRENCY: '2',
    JAVA_TOOL_OPTIONS: '-XX:ActiveProcessorCount=2',
    JVM_GC_ARGS: '-XX:+UseParallelGC -Xmx4096m -Xms128m',
    ...source,
  };
  if ((env[REPLAY_BUDGET_ENV]?.trim() ?? '') === '')
    delete env[REPLAY_BUDGET_ENV];
  applyProfileEnv(env, args);
  if (
    env['GITHUB_EVENT_NAME'] === 'pull_request' ||
    env['VERIFY_CI_STAGE'] === 'pr'
  ) {
    delete env['TURBO_TOKEN'];
    env['TURBO_CACHE'] = 'local:rw';
  }
  if (!hasRemoteCreds(env)) return env;
  env['TURBO_TEAM'] = TURBO_TEAM;
  env['TURBO_API'] = TURBO_API;
  return env;
}

const HOST_AGGREGATOR = /^verify:([a-z]+)$/;

const CI_AGGREGATOR = 'verify:ci';

export function ciVerifyArgs(
  manifests = workspaceManifests(REPO_ROOT)
): readonly string[] {
  return [
    ...(process.env['VERIFY_DEPLOYMENT'] === 'true'
      ? deploymentTasks(MAIN_VERIFY_TASKS)
      : ciStageTasks(
          MAIN_VERIFY_TASKS,
          process.env['VERIFY_CI_STAGE'],
          process.env['VERIFY_NIGHTLY_VISUAL_MATRIX'] === 'true'
        )),
    ...ciFilters(manifests),
  ];
}

export function hostVerifyArgs(
  host: Parameters<typeof hostFilters>[1],
  manifests = workspaceManifests(REPO_ROOT)
): readonly string[] {
  return [
    ...MAIN_VERIFY_TASKS.filter(
      (task) => isDefaultHost(host) || !task.includes('#')
    ),
    ...hostFilters(manifests, host),
  ];
}

export function flattenVerifyAggregators(
  taskArgs: readonly string[]
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  function pushLeaf(leaf: string): void {
    if (seen.has(leaf)) return;
    seen.add(leaf);
    out.push(leaf);
  }

  function expand(arg: string): void {
    if (arg === CI_AGGREGATOR) {
      for (const leaf of ciVerifyArgs()) pushLeaf(leaf);
      return;
    }
    const host = HOST_AGGREGATOR.exec(arg)?.[1];
    if (host !== undefined && isHost(host)) {
      for (const leaf of hostVerifyArgs(host)) pushLeaf(leaf);
      return;
    }
    const verifications = verifyAggregatorTasks(
      arg,
      MAIN_VERIFY_TASKS,
      process.env['STORYBOOK_SHARD'],
      process.env['NIGHTLY_SHARD']
    );
    if (verifications !== null) {
      for (const task of verifications) pushLeaf(task);
      return;
    }
    pushLeaf(arg);
  }

  for (const arg of taskArgs) expand(arg);

  return out;
}

function checkCacheAccess(env: NodeJS.ProcessEnv, remote: boolean): void {
  if (
    remote ||
    env['GITHUB_EVENT_NAME'] === 'pull_request' ||
    env['VERIFY_CI_STAGE'] === 'pr'
  )
    return;
  if (inCi())
    throw new Error(
      'turbo-ci-run: TURBO_TOKEN is required outside pull request CI'
    );
  console.warn('turbo-ci-run: TURBO_TOKEN missing; using local cache only.');
}

const STARTED = process.hrtime.bigint();
const phases: [phase: string, ms: number][] = [];

const msSince = (start: bigint): number =>
  Number((process.hrtime.bigint() - start) / 1_000_000n);

async function timed<T>(phase: string, run: () => T | Promise<T>): Promise<T> {
  const start = process.hrtime.bigint();
  try {
    return await run();
  } finally {
    phases.push([phase, msSince(start)]);
  }
}

export function remainingSeconds(
  limit: number,
  elapsed = msSince(STARTED)
): number {
  const remaining = limit - elapsed / 1000;
  if (!(remaining > 0)) throw new Error('Verification deadline exhausted');
  return remaining;
}

function exitWithDurations(
  started: bigint,
  code: number,
  limit: number
): never {
  if (code === 0) remainingSeconds(limit, msSince(started));
  process.stdout.write(`${formatDurations(msSince(started), phases)}\n`);
  process.exit(code);
}

function turboCiFlags(
  cache: string,
  logOrder: string,
  ui: string | undefined,
  concurrency: string
): string[] {
  const TURBO_OUTPUT_LOGS =
    process.env['TURBO_OUTPUT_LOGS']?.trim() || 'errors-only';
  const TURBO_CI_FLAGS = [
    `--concurrency=${concurrency}`,
    `--cache-workers=${String(verifyCacheConcurrency(process.env, CACHE_WORKERS))}`,
    `--cache=${cache}`,
    '--framework-inference=false',
    '--summarize',
    `--output-logs=${TURBO_OUTPUT_LOGS}`,
    `--log-order=${logOrder}`,
    ...(ui !== undefined ? [`--ui=${ui}`] : []),
  ] as const;
  return [...TURBO_CI_FLAGS, ...keepGoingFlags()];
}

function keepGoingFlags(): readonly string[] {
  return activeProfile().continueAfterFailure &&
    !process.argv.includes(RESTORE_OUTPUTS_FLAG)
    ? ['--continue=dependencies-successful']
    : [];
}

function cliTaskArgs(): string[] {
  const args = process.argv
    .slice(2)
    .filter((arg) => arg !== RESTORE_OUTPUTS_FLAG && arg !== PLAN_FLAG);
  if (args.length === 0) {
    console.error(
      'usage: bun run platform/build/workspace-cli-harness/scripts/turbo-ci-run.ts <turbo run args…>'
    );
    process.exit(1);
  }
  return args;
}

type RunAnnouncement = {
  readonly cache: string;
  readonly logOrder: string;
  readonly ui: string | undefined;
  readonly deadlineSeconds: number;
  readonly remote: boolean;
  readonly env: NodeJS.ProcessEnv;
};

function announceRun(args: RunAnnouncement): void {
  const { cache, logOrder, ui, deadlineSeconds, remote, env } = args;
  const deadline = Number.isFinite(deadlineSeconds)
    ? `${String(deadlineSeconds)}s`
    : 'none';
  const creds = remote
    ? ` (remote creds present; api=${env['TURBO_API'] ?? TURBO_API}; team=${env['TURBO_TEAM'] ?? TURBO_TEAM})`
    : ' (local cache only)';
  process.stdout.write(
    `turbo-ci-run: cache=${cache} concurrency=${resolveConcurrency()} log-order=${logOrder} deadline=${deadline}` +
      (ui !== undefined ? ` ui=${ui}` : '') +
      creds +
      '\n'
  );
}

async function warmInputs(
  plan: RunPlan | null,
  env: NodeJS.ProcessEnv
): Promise<void> {
  if (plan === null) return;
  if (plan.remoteHits.length > 0)
    await timed('prefetch', () => prefetchRemoteHits(plan, REPO_ROOT, env));
  await timed('toolchains', () =>
    installTaskToolchains(
      plan.toExecute.map((task) => task.taskId),
      REPO_ROOT
    )
  );
}

export function assertPrRun(
  env: NodeJS.ProcessEnv,
  args: readonly string[]
): void {
  const event = env['GITHUB_EVENT_NAME'];
  const hosted = event === 'pull_request' || event === 'pull_request_target';
  if (
    !hosted &&
    !(env['VERIFY_CI_STAGE'] === 'pr' && args.includes(CI_AGGREGATOR))
  )
    return;
  checkPrSelection(env, hosted);
  if (args.length !== 1 || args[0] !== CI_AGGREGATOR)
    throw new Error('PR verification must execute verify:ci without filters');
  checkPrDeadline(env);
}

function checkPrDeadline(env: NodeJS.ProcessEnv): void {
  const seconds = env[RUN_DEADLINE_ENV] ?? '';
  if (
    !/^[1-9]\d*$/.test(seconds) ||
    Number(seconds) > PR_DEADLINE_SECONDS ||
    (env['VERIFY_TIME_LIMITS'] ?? 'on') !== 'on' ||
    (env['QUINT_VERIFY_TIME_SCALE'] ?? '1') !== '1'
  )
    throw new Error('PR verification requires a bounded deadline');
}

function checkPrSelection(env: NodeJS.ProcessEnv, hosted: boolean): void {
  const shard = env['VERIFY_PR_SHARD'] ?? '';
  if (
    env['VERIFY_CI_STAGE'] !== 'pr' ||
    env['VERIFY_PROFILE'] !== 'release' ||
    env['VERIFY_DEPLOYMENT'] === 'true' ||
    (hosted ? !/^[1-9]\d*\/[1-9]\d*$/.test(shard) : shard !== '')
  )
    throw new Error('PR verification requires the assigned PR tasks');
}

async function main(started: bigint): Promise<void> {
  const args = process.argv.slice(2);
  assertPrRun(process.env, args);
  const env = turboChildEnv(process.env, args);
  writePlatformCacheKey(
    REPO_ROOT,
    process.env['VERIFY_CI_STAGE'] === 'pr' ? 'pr' : 'runtime'
  );
  const remote = hasRemoteCreds(env);
  checkCacheAccess(env, remote);
  const cache = resolveCacheFlag(env, remote);
  const logOrder =
    process.env['TURBO_LOG_ORDER']?.trim() || (inCi() ? 'grouped' : 'auto');
  const ui = resolveUi(process.env);
  const restore = process.argv.includes(RESTORE_OUTPUTS_FLAG);
  const rawTaskArgs = cliTaskArgs();
  const mode = resolveRunMode(rawTaskArgs);
  const taskArgs = prepareTaskArgs(rawTaskArgs);
  env[SECRETS_RANGE_ENV] = secretsScanRange(env);
  const changes = pullRequestChanges(rawTaskArgs, env);
  const ci = inCi();
  const slowRunner = slowCiRunner(ci, availableParallelism());
  const deadlineSeconds = deadlineFor(rawTaskArgs, mode, slowRunner, ci);
  const config = { cache, logOrder, ui, deadlineSeconds, env };
  announceRun({ ...config, remote });
  const fullRunArgs = [
    'run',
    ...taskArgs,
    ...rootExcludeFiltersFor(taskArgs),
    ...runModeFlags(mode),
  ];
  const planned = await timed('plan', () =>
    planOrNull({ runArgs: fullRunArgs, cache, env, changes, root: REPO_ROOT })
  );
  const finish = (status: number, ran: boolean) =>
    exitWithDurations(
      started,
      finalExitCode({ status, slowRunner, ran, root: REPO_ROOT }),
      deadlineSeconds
    );
  if (process.argv.includes(PLAN_FLAG))
    exitWithDurations(started, 0, deadlineSeconds);
  const plan = restore && planned ? restoreEveryHit(planned) : planned;
  if (plan !== null && plan.toExecute.length === 0 && !restore)
    return finish(0, false);
  await warmInputs(plan, env);
  const context = { restore, changes, root: REPO_ROOT, env };
  const runArgs = turboRunArgs(fullRunArgs, plan, context);
  const status = await timed('turbo', () =>
    executeRun({ ...config, plan, runArgs }, started)
  );
  killOrphanEsbuildServices({ commandIncludes: REPO_ROOT });
  finish(status, true);
}

type Execution = Omit<RunAnnouncement, 'remote'> & {
  readonly runArgs: readonly string[];
  readonly plan: RunPlan | null;
};
function executeRun(options: Execution, started: bigint): Promise<number> {
  const execConcurrency = applyPrThreadBudget({
    stage: process.env['VERIFY_CI_STAGE'],
    plan: options.plan,
    cpus: availableParallelism(),
    concurrency: Number(resolveConcurrency()),
    env: options.env,
  });
  const flags = turboCiFlags(
    options.cache,
    options.logOrder,
    options.ui,
    String(execConcurrency)
  );
  const stopHeartbeat = startHeartbeat();
  return runTurbo([...options.runArgs, ...flags], options.env, {
    deadlineSeconds: remainingSeconds(
      options.deadlineSeconds,
      msSince(started)
    ),
    root: REPO_ROOT,
  }).finally(stopHeartbeat);
}

function deadlineFor(
  rawTaskArgs: readonly string[],
  mode: RunMode,
  slowRunner: boolean,
  ci: boolean
): number {
  const runDeadline = resolveRunDeadlineSeconds(process.env, {
    isHealth: mode === 'health',
    slowRunner,
    warmRunner: ci && !slowRunner,
  });
  if (!Number.isFinite(runDeadline)) return runDeadline;
  const override = Number.parseInt(process.env[RUN_DEADLINE_ENV] ?? '', 10);
  const suite =
    Number.isInteger(override) && override > 0
      ? null
      : suiteDeadlineSeconds(rawTaskArgs);
  return suite ?? runDeadline;
}

function prepareTaskArgs(raw: readonly string[]): string[] {
  const args = flattenVerifyAggregators(raw);
  if (args.includes('@platform/workspace-cli-harness#ci:audit'))
    captureAudit(REPO_ROOT);
  return args;
}

const RESTORE_OUTPUTS_FLAG = '--restore-outputs';
const PLAN_FLAG = '--plan';

function pullRequestChanges(
  rawTaskArgs: readonly string[],
  env: NodeJS.ProcessEnv
): readonly Change[] | undefined {
  if (
    process.env['VERIFY_CI_STAGE'] !== 'pr' ||
    !rawTaskArgs.includes(CI_AGGREGATOR)
  )
    return undefined;
  const select = inGithubActions() ? prChanges : localPrChanges;
  return select(env[SECRETS_RANGE_ENV] ?? '', REPO_ROOT);
}

export function rootExcludeFiltersFor(taskArgs: readonly string[]): string[] {
  const hasExplicitFilter = taskArgs.some((a) => a.startsWith('--filter='));
  const hasPackageTasks = taskArgs.some(
    (a) => !a.startsWith('//') && !a.startsWith('--') && !a.includes('#')
  );
  if (hasExplicitFilter || !hasPackageTasks) return [];
  const filters = [...ciFilters(workspaceManifests(REPO_ROOT))];
  if (taskArgs.some((a) => a.startsWith('//'))) filters.push('--filter=//');
  return filters;
}

if (import.meta.main)
  await runLocalCommand(() => main(inCi() ? STARTED : process.hrtime.bigint()));
