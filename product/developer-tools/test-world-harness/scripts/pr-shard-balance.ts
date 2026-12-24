// @io-wall-ok filesystem
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const MEMBER = /^(libs|pkgs)\/[a-z0-9-]+-ts$/;

const SOLO_PACKAGES: ReadonlySet<string> = new Set([
  'product/app-shell/app-shell-server',
  'product/games/numberlink/numberlink-shared',
  'product/games/sokoban/sokoban-shared',
  'platform/sync-engine/sync-engine-server',
]);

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

type NamedTask = {
  readonly taskId: string;
};

function compareTaskId(a: NamedTask, b: NamedTask): number {
  if (a.taskId < b.taskId) return -1;
  return a.taskId > b.taskId ? 1 : 0;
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
