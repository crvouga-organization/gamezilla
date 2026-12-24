// @io-wall-ok process
import { keepTogether } from '@product/test-world-harness/pr-shard-balance';
import {
  type Change,
  describePrSelection,
  packageDirectories,
  selectPrTasks,
} from './pr-selection';
import { captureTurboDryRun } from './turbo-dry-run';
import type { DryRunTask } from './turbo-dry-run-projection';
import {
  dryRunPlan,
  localCacheFlag,
  planFromDryRun,
  type RunPlan,
  readsRemoteCache,
  resolveRemoteHits,
  wallArtifactQuery,
} from './turbo-preflight';
import { sharedTypeChecks } from './type-batch-plan';
import { readTaskCosts, type TaskCosts } from './verify-task-costs';

export type PrShard = {
  readonly index: number;
  readonly total: number;
};

export function parsePrShard(spec: string | undefined): PrShard | null {
  const trimmed = spec?.trim();
  if (trimmed === undefined || trimmed.length === 0) return null;
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(trimmed);
  if (match === null) {
    throw new Error(
      `VERIFY_PR_SHARD must be <index>/<total>, got "${trimmed}"`
    );
  }
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (index > total) {
    throw new Error(
      `VERIFY_PR_SHARD index ${String(index)} exceeds total ${String(total)}`
    );
  }
  return { index, total };
}

function reserveRunner(
  assigned: Set<number>,
  index: number,
  total: number
): void {
  assigned.add(index);
  if (assigned.size >= total) assigned.clear();
}

function lightestBucketIndex(
  loads: readonly number[],
  assigned?: Set<number>
): number {
  let best = -1;
  let minimum = Infinity;
  for (const [index, load] of loads.entries()) {
    if (load >= minimum || assigned?.has(index)) continue;
    best = index;
    minimum = load;
  }
  if (best === -1) best = 0;
  if (assigned) reserveRunner(assigned, best, loads.length);
  return best;
}

const TASK_COST_FLOORS: Readonly<Record<string, number>> = {
  '@product/journey-scenarios-harness#test': 60,
  '@product/journey-scenarios-harness#test:unit:1': 85,
  '@product/command-scenarios-harness#test:unit:2': 115,
  '@product/journey-scenarios-harness#test:unit:2': 75,
  '@product/journey-scenarios-harness#test:unit:3': 55,
  '@product/journey-scenarios-harness#test:unit:4': 55,
  '@product/command-scenarios-harness#test': 80,
  '@platform/workspace-cli-harness#test': 78,
  '@product/match-scenarios-harness#test': 77,
  '@product/membership-scenarios-harness#test': 47,
  '@product/app-shell-server#test': 74,
  '@platform/service-scenarios-harness#test': 48,
  '@platform/service-scenarios-harness#test:unit:1': 48,
  '@platform/service-scenarios-harness#test:unit:2': 48,
  '@product/command-scenarios-harness#test:unit:1': 41,
  '@product/turn-game-scenarios-harness#test': 30,
  '@product/turn-game-scenarios-harness#test:unit:1': 30,
  '@product/turn-game-scenarios-harness#test:unit:2': 45,
  '@platform/workspace-cli-harness#verify:type-batch': 31,
  '@product/app-shell-server#lint': 28,
  '@platform/workspace-cli-harness#lint': 85,
  '@product/chess-board-harness#test': 65,
  '@product/spaces-harness#tc': 50,
  '@product/spaces-client#tc': 45,
  '@product/chess-root-client#tc': 43,
  '@product/profile-harness#tc': 42,
  '@apps/stack#tc': 65,
  '@product/friends-harness#test': 75,
  '@product/profile-harness#test': 55,
  '@product/hearts-harness#test': 52,
  '@product/game-session-client#lint': 42,
  '@product/storybook-harness#lint': 45,
  '@product/game-session-client#test': 45,
  '@product/app-shell-harness#lint': 26,
  '@product/game-board-ui-client#lint': 26,
  '@product/game-session-shared#lint': 25,
  '@product/spaces-client#lint': 27,
  '@product/game-matchmaking-client#lint': 31,
  '@product/game-puzzle-client#lint': 33,
  '@product/test-world-harness#lint': 27,
  '@product/permissions-harness#test': 40,
  '@product/synthetic-population-harness#test': 40,
  '@product/spaces-client#test': 24,
  '@product/app-shell-harness#tc': 40,
  '@apps/synthetic-population-worker#tc': 40,
  '@product/light-cycles-harness#tc': 45,
  '@product/game-plugins-harness#tc': 47,
  '@product/pong-harness#tc': 44,
  '@product/battleship-harness#tc': 41,
  '@product/hearts-harness#tc': 41,
  '@product/connect-four-harness#tc': 39,
  '@product/quoridor-harness#test': 56,
  '@product/quoridor-harness#tc': 55,
  '@product/app-shell-client#tc': 54,
  '@product/game-plugins-harness#lint': 91,
  '@product/light-cycles-harness#lint': 33,
  '@product/game-scenarios-harness#lint': 30,
  '@product/synthetic-population-harness#lint': 30,
  '@product/chess-root-harness#test': 47,
  '@product/connect-four-harness#test': 40,
  '@product/pong-harness#test': 55,
  '@product/word-tiles-client#tc': 32,
  '@product/battleship-client#test': 65,
  '@apps/stack#verify:bundle-budget': 25,
  '@apps/stack#verify:worker-bundle': 25,
  '@apps/stack#verify:worker-retirement': 25,
};

function largeTypeCheck(taskId: string): boolean {
  return (
    taskId.endsWith('harness-ts#tc') ||
    (taskId.startsWith('@apps/') && taskId.endsWith('#tc'))
  );
}

function typeCostFloor(taskId: string): number {
  if (largeTypeCheck(taskId)) return 40;
  if (taskId.endsWith('-harness-ts#test')) return 30;
  if (taskId.endsWith('#tc')) return 20;
  if (taskId.includes('#test')) return 18;
  if (taskId.endsWith('#lint')) return 6;
  return 2;
}

function estimatedTaskCost(taskId: string, costs: TaskCosts): number {
  const floor = Math.max(TASK_COST_FLOORS[taskId] ?? 0, typeCostFloor(taskId));
  const recorded = costs[taskId];
  return recorded === undefined ? floor : Math.max(1, floor, recorded);
}

function runnerLoad(task: DryRunTask, cost: number): number {
  const workers = /\bbun\s+test\b.*?\s--parallel[= ]([1-9]\d*)\b/.exec(
    task.command
  );
  if (workers === null) return cost;
  const extraWorkers = Math.min(2, Number(workers[1]) - 1);
  return cost * (1 + extraWorkers / 4);
}

function usesWebBuild(task: DryRunTask): boolean {
  return (
    Array.isArray(task.dependencies) &&
    task.dependencies.includes('@apps/stack#build')
  );
}

function runnerForTask(loads: readonly number[]) {
  const paired = new Map<string, number>();
  return (task: DryRunTask, assigned?: Set<number>): number => {
    const [pkg, kind] = task.taskId.split('#');
    if (!pkg || (kind !== 'tc' && kind !== 'test'))
      return lightestBucketIndex(loads, assigned);
    const sibling = paired.get(pkg);
    const weights = loads.map((load, i) => (i === sibling ? load + 30 : load));
    const runner = lightestBucketIndex(weights, assigned);
    paired.set(pkg, runner);
    return runner;
  };
}

function reservesSuiteSlot(task: DryRunTask): boolean {
  return task.taskId === '@apps/stack#tc' || usesWebBuild(task);
}

type RunnerSets = {
  readonly typeChecks: Set<number>;
  readonly clientChecks: Set<number>;
  readonly longTests: Set<number>;
  readonly lints: Set<number>;
};

function lintRunnerSet(
  cost: number,
  runnerCount: number,
  sets: RunnerSets
): Set<number> | undefined {
  if (cost >= 70) return sets.longTests;
  if (runnerCount >= 4 && (runnerCount < 8 || cost >= 20)) return sets.lints;
  return undefined;
}

function assignedRunnerSet(
  task: DryRunTask,
  cost: number,
  runnerCount: number,
  sets: RunnerSets
): Set<number> | undefined {
  if (task.taskId.endsWith('#lint'))
    return lintRunnerSet(cost, runnerCount, sets);
  if (largeTypeCheck(task.taskId)) return sets.typeChecks;
  if (task.taskId.endsWith('-client-ts#tc')) return sets.clientChecks;
  if (
    (task.taskId.endsWith('#test') || task.taskId.includes('#test:unit:')) &&
    cost >= 30
  )
    return sets.longTests;
  return undefined;
}

function balancedRunner(loads: readonly number[]) {
  const sets: RunnerSets = {
    typeChecks: new Set<number>(),
    clientChecks: new Set<number>(),
    longTests: new Set<number>(),
    lints: new Set<number>(),
  };
  const chooseRunner = runnerForTask(loads);
  return (task: DryRunTask, cost: number): number => {
    const assigned = assignedRunnerSet(task, cost, loads.length, sets);
    const target = chooseRunner(task, assigned);
    if (loads.length >= 4 && reservesSuiteSlot(task))
      reserveRunner(sets.longTests, target, loads.length);
    return target;
  };
}

function uiOrHarness(taskId: string): boolean {
  return (
    taskId.startsWith('@apps/') || /[-\/](client|harness)-ts#/.test(taskId)
  );
}

export function partitionPrTasks(
  tasks: readonly DryRunTask[],
  shard: PrShard,
  costs: TaskCosts
): readonly DryRunTask[] {
  if (shard.total <= 1) return tasks;
  const web = tasks
    .filter(usesWebBuild)
    .sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));
  const buildCost = web.reduce(
    (sum, task) => sum + estimatedTaskCost(task.taskId, costs),
    costs['@apps/stack#build'] ?? 0
  );
  const priority = (task: DryRunTask) =>
    usesWebBuild(task) ? buildCost : estimatedTaskCost(task.taskId, costs);
  const early = (task: DryRunTask) =>
    uiOrHarness(task.taskId) ||
    (task.taskId.endsWith('#lint') && priority(task) >= 20);
  const ordered = tasks
    .filter((task) => !usesWebBuild(task) || task === web[0])
    .sort((a, b) => {
      if (shard.total >= 4 && early(a) !== early(b)) return early(a) ? -1 : 1;
      const costDiff = priority(b) - priority(a);
      if (costDiff !== 0) return costDiff;
      return a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0;
    });
  const loads = Array.from({ length: shard.total }, () => 0);
  const buckets: DryRunTask[][] = Array.from({ length: shard.total }, () => []);
  const chooseRunner = balancedRunner(loads);
  for (const task of ordered) {
    const cost = priority(task);
    const target = chooseRunner(task, cost);
    if (task === web[0]) buckets[target]?.push(...web);
    else buckets[target]?.push(task);
    loads[target] = (loads[target] ?? 0) + runnerLoad(task, cost);
  }
  return buckets[shard.index - 1] ?? [];
}

export type PlanRequest = {
  readonly runArgs: readonly string[];
  readonly cache: string;
  readonly env: NodeJS.ProcessEnv;
  readonly changes: readonly Change[] | undefined;
  readonly root: string;
  readonly captureDryRun?: typeof captureTurboDryRun;
};

const LISTED_MISSES = 25;

export async function planOrNull(
  request: PlanRequest
): Promise<RunPlan | null> {
  const { runArgs, cache, changes } = request;
  const flags = runArgs.filter((arg) => arg.startsWith('-'));
  if (flags.some((flag) => !flag.startsWith('--filter='))) return null;
  const local = localCacheFlag(cache);
  const askRemote = local !== null && readsRemoteCache(cache);
  const dryRunArgs = [
    ...runArgs,
    `--cache=${local ?? cache}`,
    '--framework-inference=false',
  ];
  let plan: RunPlan;
  try {
    plan = await computePlan(dryRunArgs, askRemote, request);
  } catch (error) {
    if (changes !== undefined) throw error;
    console.warn(
      `turbo-ci-run: dry run failed (${String(error)}); running unplanned.`
    );
    return null;
  }
  logPlan(plan);
  return plan;
}

async function computePlan(
  dryRunArgs: readonly string[],
  askRemote: boolean,
  request: PlanRequest
): Promise<RunPlan> {
  const { env, changes, root } = request;
  let plan =
    changes === undefined
      ? dryRunPlan(dryRunArgs, root, env)
      : pullRequestPlan(dryRunArgs, { ...request, changes });
  if (askRemote && plan.toExecute.length > 0) {
    const statuses = new Map<number, number>();
    const query = wallArtifactQuery(env, (status) => {
      statuses.set(status, (statuses.get(status) ?? 0) + 1);
    });
    plan = await resolveRemoteHits(plan, query);
    process.stdout.write(
      'turbo-ci-run: remote artifact lookup counts by status ' +
        JSON.stringify(Object.fromEntries(statuses)) +
        '\n'
    );
  }
  return plan;
}

function logPlan(plan: RunPlan): void {
  const cached = plan.tasks.length - plan.toExecute.length;
  process.stdout.write(
    `turbo-ci-run: ${String(plan.tasks.length)} tasks — ${String(cached)} cached, ` +
      `${String(plan.toExecute.length)} to execute\n`
  );
  for (const task of plan.toExecute.slice(0, LISTED_MISSES)) {
    process.stdout.write(`  miss  ${task.taskId}\n`);
  }
  if (plan.toExecute.length > LISTED_MISSES) {
    process.stdout.write(
      `  … and ${String(plan.toExecute.length - LISTED_MISSES)} more\n`
    );
  }
  if (plan.toExecute.length === 0) {
    process.stdout.write(
      'turbo-ci-run: every task is a cache hit (a cached result is a passed ' +
        'result for these exact inputs); nothing to run.\n'
    );
  }
}

function pullRequestPlan(
  dryRunArgs: readonly string[],
  request: PlanRequest & { readonly changes: readonly Change[] }
): RunPlan {
  const { env, changes, root, captureDryRun } = request;
  const dryRun = (captureDryRun ?? captureTurboDryRun)(
    dryRunArgs,
    root,
    env,
    changes.map((change) => change.path)
  );
  const costs = readTaskCosts();
  const selection = selectPrTasks(dryRun, changes, {
    packages: packageDirectories(root),
    costs,
  });
  for (const line of describePrSelection(selection, changes))
    process.stdout.write(`${line}\n`);
  const shard = parsePrShard(env['VERIFY_PR_SHARD']);
  const sharded = shard !== null && shard.total > 1;
  const tasks = sharded
    ? keepTogether(
        selection.tasks,
        sharedTypeChecks(selection.tasks, changes, root),
        costs,
        (rest, weighted) => partitionPrTasks(rest, shard, weighted)
      )
    : selection.tasks;
  if (sharded) {
    process.stdout.write(
      `turbo-ci-run: PR shard ${String(shard.index)}/${String(shard.total)}: ${String(tasks.length)}/${String(selection.tasks.length)} tasks\n`
    );
  }
  return planFromDryRun({ ...dryRun, tasks });
}
