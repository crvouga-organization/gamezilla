// @io-wall-ok filesystem process
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export type ShardableTask = {
  readonly taskId: string;
  readonly hit: boolean;
  readonly dependencies: readonly string[];
};

export type ShardablePlan<T extends ShardableTask> = {
  readonly tasks: readonly T[];
  readonly toExecute: readonly T[];
  readonly remoteHits: readonly T[];
};

type PrShard = {
  readonly index: number;
  readonly total: number;
};

const MEMBER = /^(libs|pkgs)\/[a-z0-9-]+-ts$/;

const SOLO_PACKAGES: ReadonlySet<string> = new Set([
  'libs/runtime-server-ts',
  'libs/numberlink-shared-ts',
  'libs/sokoban-shared-ts',
]);

const TASK_COST_FLOORS: Readonly<Record<string, number>> = {
  '@libs/tools-harness-ts#test': 380,
  '@libs/tools-harness-ts#lint': 45,
  '@pkgs/chess-board-root-harness-ts#test': 65,
  '@libs/spaces-harness-ts#tc': 50,
  '@libs/spaces-client-ts#tc': 45,
  '@libs/chess-root-client-ts#tc': 43,
  '@libs/profile-harness-ts#tc': 42,
  '@apps/product-ts#tc': 65,
  '@libs/friends-harness-ts#test': 60,
  '@libs/profile-harness-ts#test': 55,
  '@libs/hearts-harness-ts#test': 52,
  '@libs/game-session-client-ts#lint': 29,
  '@libs/game-session-shared-ts#lint': 25,
  '@libs/spaces-client-ts#lint': 27,
  '@libs/game-matchmaking-client-ts#lint': 31,
  '@libs/game-puzzle-client-ts#lint': 33,
  '@libs/harness-ts#lint': 27,
  '@libs/permissions-harness-ts#test': 40,
  '@libs/synthetic-population-harness-ts#test': 40,
  '@libs/spaces-client-ts#test': 24,
  '@libs/runtime-harness-ts#tc': 40,
  '@apps/synthetic-population-worker-ts#tc': 40,
  '@libs/light-cycles-harness-ts#tc': 45,
  '@apps/product-ts#build:web': 65,
  '@apps/product-ts#verify:bundle-budget': 25,
  '@apps/product-ts#verify:worker-bundle': 25,
  '@apps/product-ts#verify:worker-retirement': 25,
  '@libs/runtime-server-ts#test': 45,
  '@libs/game-puzzle-shared-ts#test': 28,
  '@libs/connect-four-shared-ts#test': 24,
  '@libs/chess-rules-shared-ts#test': 24,
  '@libs/numberlink-shared-ts#test': 24,
  '@libs/quoridor-shared-ts#test': 20,
  '@libs/battleship-shared-ts#test': 15,
  '@pkgs/ui-root-client-ts#lint': 32,
  '@pkgs/sync-engine-harness-ts#lint': 25,
};

const UNMEASURED_TASK_COSTS: Readonly<Record<string, number>> = {
  lint: 4,
  tc: 6,
  test: 8,
};

function parseShard(spec: string | undefined): PrShard | null {
  const trimmed = spec?.trim();
  if (!trimmed) return null;
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(trimmed);
  if (match === null) return null;
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (index > total) return null;
  return { index, total };
}

function isLargeShard(spec: string | undefined): PrShard | null {
  const shard = parseShard(spec);
  return shard !== null && shard.total >= 8 ? shard : null;
}

function planEnvForShard(
  env: NodeJS.ProcessEnv,
  hasChanges: boolean
): NodeJS.ProcessEnv {
  if (!hasChanges || isLargeShard(env['VERIFY_PR_SHARD']) === null) return env;
  const copy: NodeJS.ProcessEnv = { ...env };
  delete copy['VERIFY_PR_SHARD'];
  return copy;
}

export function batchableUnitTasks<T extends { readonly taskId: string }>(
  tasks: readonly T[],
  root: string
): T[] {
  return tasks.filter((task) => {
    if (!task.taskId.startsWith('@') || !task.taskId.endsWith('#test'))
      return true;
    const dir = task.taskId.slice(1, -5);
    if (!MEMBER.test(dir)) return true;
    if (SOLO_PACKAGES.has(dir)) return false;
    return !existsSync(join(root, dir, 'tests/mutation.test.ts'));
  });
}

function taskCost(
  taskId: string,
  costs: Readonly<Record<string, number>>
): number {
  const measured = costs[taskId] ?? 0;
  const floor = TASK_COST_FLOORS[taskId] ?? 0;
  if (measured > 0 || floor > 0) return Math.max(measured, floor);
  const kind = taskId.split('#')[1] ?? '';
  return UNMEASURED_TASK_COSTS[kind] ?? 1;
}

function usesWebBuild(task: ShardableTask): boolean {
  return (
    task.taskId === '@apps/product-ts#build:web' ||
    task.dependencies.includes('@apps/product-ts#build:web')
  );
}

function largeTypeCheck(taskId: string): boolean {
  return (
    taskId.endsWith('#tc') &&
    (taskId.startsWith('@apps/') || taskId.includes('-harness-ts#'))
  );
}

function runnerLoad(task: ShardableTask, cost: number): number {
  if (task.taskId.endsWith('#tc')) return cost * 1.5;
  if (task.taskId.endsWith('#lint')) return cost * 1.5;
  return cost;
}

function reserveRunner(
  assigned: Set<number>,
  index: number,
  total: number,
  skipFirst: boolean
): void {
  assigned.add(index);
  const targetSize = skipFirst ? total - 1 : total;
  if (assigned.size >= targetSize) {
    assigned.clear();
    if (skipFirst) assigned.add(0);
  }
}

function lightestBucketIndex(
  loads: readonly number[],
  assigned: Set<number> | undefined,
  skipFirst: boolean
): number {
  let best = -1;
  let minimum = Infinity;
  for (const [index, load] of loads.entries()) {
    if (skipFirst && index === 0) continue;
    if (load >= minimum || assigned?.has(index)) continue;
    best = index;
    minimum = load;
  }
  if (best === -1) best = 0;
  if (assigned) reserveRunner(assigned, best, loads.length, skipFirst);
  return best;
}

function runnerForTask(loads: readonly number[]) {
  const paired = new Map<string, number>();
  return (
    task: ShardableTask,
    assigned: Set<number> | undefined,
    skipFirst: boolean
  ): number => {
    const [pkg, kind] = task.taskId.split('#');
    if (!pkg || (kind !== 'tc' && kind !== 'test'))
      return lightestBucketIndex(loads, assigned, skipFirst);
    const sibling = paired.get(pkg);
    const weights = loads.map((load, i) => (i === sibling ? load + 30 : load));
    const runner = lightestBucketIndex(weights, assigned, skipFirst);
    paired.set(pkg, runner);
    return runner;
  };
}

type RunnerSets = {
  readonly typeChecks: Set<number>;
  readonly clientChecks: Set<number>;
  readonly longTests: Set<number>;
  readonly lints: Set<number>;
};

function reservedSetFor(
  task: ShardableTask,
  cost: number,
  sets: RunnerSets
): Set<number> | undefined {
  if (task.taskId.endsWith('#lint') && cost >= 20) return sets.lints;
  if (largeTypeCheck(task.taskId)) return sets.typeChecks;
  if (task.taskId.endsWith('-client-ts#tc')) return sets.clientChecks;
  if (task.taskId.endsWith('#test') && cost >= 30) return sets.longTests;
  return undefined;
}

function reservesSuiteSlot(task: ShardableTask): boolean {
  return (
    task.taskId === '@apps/product-ts#tc' ||
    task.taskId === '@libs/tools-harness-ts#test' ||
    usesWebBuild(task)
  );
}

function balancedRunner(loads: readonly number[], skipFirst: boolean) {
  const initial = skipFirst ? [0] : [];
  const sets: RunnerSets = {
    typeChecks: new Set<number>(initial),
    clientChecks: new Set<number>(initial),
    longTests: new Set<number>(initial),
    lints: new Set<number>(initial),
  };
  const chooseRunner = runnerForTask(loads);
  return (task: ShardableTask, cost: number): number => {
    const assigned = reservedSetFor(task, cost, sets);
    const deferFirst =
      skipFirst && (loads[0] ?? 0) > Math.max(...loads.slice(1));
    const target = chooseRunner(task, assigned, deferFirst);
    if (loads.length >= 4 && reservesSuiteSlot(task))
      reserveRunner(sets.longTests, target, loads.length, deferFirst);
    return target;
  };
}

type NamedTask = Pick<ShardableTask, 'taskId'>;

function compareTaskId(a: NamedTask, b: NamedTask): number {
  if (a.taskId < b.taskId) return -1;
  return a.taskId > b.taskId ? 1 : 0;
}

function partitionTasks<T extends ShardableTask>(
  tasks: readonly T[],
  shard: PrShard,
  costs: Readonly<Record<string, number>>
): T[] {
  const web = tasks.filter(usesWebBuild).toSorted(compareTaskId);
  const webCost = web.reduce(
    (sum, task) => sum + taskCost(task.taskId, costs),
    0
  );
  const priority = (task: T) =>
    task === web[0] ? webCost : taskCost(task.taskId, costs);
  const ordered = tasks
    .filter((task) => !usesWebBuild(task) || task === web[0])
    .toSorted((a, b) => {
      const diff = priority(b) - priority(a);
      return diff !== 0 ? diff : compareTaskId(a, b);
    });
  const loads = Array.from({ length: shard.total }, () => 0);
  const buckets: T[][] = Array.from({ length: shard.total }, () => []);
  const heavyPreflight = tasks.length >= 200;
  loads[0] = heavyPreflight
    ? Math.min(1400, (15 * tasks.length) / shard.total)
    : Math.min(32, (2 * tasks.length) / shard.total);
  const chooseRunner = balancedRunner(loads, heavyPreflight);
  for (const task of ordered) {
    const cost = priority(task);
    const target = chooseRunner(task, cost);
    if (task === web[0]) buckets[target]?.push(...web);
    else buckets[target]?.push(task);
    loads[target] = (loads[target] ?? 0) + runnerLoad(task, cost);
  }
  return buckets[shard.index - 1] ?? [];
}

function sharedTypeCheckCost(packages: number): number {
  return Math.min(20 * packages, 60 + Math.ceil(packages / 8));
}

export function keepTogether<T extends NamedTask>(
  tasks: readonly T[],
  together: readonly T[],
  costs: Readonly<Record<string, number>>,
  partition: (
    tasks: readonly T[],
    costs: Readonly<Record<string, number>>
  ) => readonly T[]
): readonly T[] {
  const [lead, ...followers] = together.toSorted(compareTaskId);
  if (lead === undefined) return partition(tasks, costs);
  const following = new Set(followers.map((task) => task.taskId));
  const assigned = partition(
    tasks.filter((task) => !following.has(task.taskId)),
    { ...costs, [lead.taskId]: sharedTypeCheckCost(together.length) }
  );
  return assigned.some((task) => task.taskId === lead.taskId)
    ? [...assigned, ...followers]
    : assigned;
}

export async function planSharded<
  T extends ShardableTask,
  R extends {
    readonly env: NodeJS.ProcessEnv;
    readonly changes: readonly unknown[] | undefined;
  },
>(
  compute: (request: R) => Promise<ShardablePlan<T> | null>,
  request: R,
  costs: Readonly<Record<string, number>>,
  together: (tasks: readonly T[]) => readonly T[]
): Promise<ShardablePlan<T> | null> {
  const env = planEnvForShard(request.env, request.changes !== undefined);
  const plan = await compute({ ...request, env });
  const shard = isLargeShard(request.env['VERIFY_PR_SHARD']);
  if (plan === null || shard === null) return plan;
  return rebalancePrPlan(plan, shard, (tasks) =>
    keepTogether(tasks, together(tasks), costs, (rest, weighted) =>
      partitionTasks(rest, shard, weighted)
    )
  );
}

function rebalancePrPlan<T extends ShardableTask>(
  plan: ShardablePlan<T>,
  shard: PrShard,
  partition: (tasks: readonly T[]) => readonly T[]
): ShardablePlan<T> {
  const selected = partition(plan.tasks);
  process.stdout.write(
    `turbo-ci-run: PR shard ${String(shard.index)}/${String(shard.total)}: ${String(selected.length)}/${String(plan.tasks.length)} tasks\n`
  );
  const selectedIds = new Set(selected.map((task) => task.taskId));
  return {
    tasks: selected,
    toExecute: selected.filter((task) => !task.hit),
    remoteHits: plan.remoteHits.filter((task) => selectedIds.has(task.taskId)),
  };
}
