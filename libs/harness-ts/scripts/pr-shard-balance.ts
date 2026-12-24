// @io-wall-ok filesystem

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readWorkspaces, workspaceTier } from '@pkgs/fs-server-ts/workspaces';

const SOLO_PACKAGES: ReadonlySet<string> = new Set([
  'libs/runtime-server-ts',
  'libs/numberlink-shared-ts',
  'libs/sokoban-shared-ts',
  'pkgs/sync-engine-server-ts',
]);

export function batchableUnitTasks<T extends { readonly taskId: string }>(
  tasks: readonly T[],
  root: string
): T[] {
  const byName = new Map(
    readWorkspaces(root).map((workspace) => [workspace.name, workspace])
  );
  return tasks.filter((task) => {
    if (!task.taskId.startsWith('@') || !task.taskId.endsWith('#test'))
      return true;
    const workspace = byName.get(task.taskId.slice(0, -'#test'.length));
    if (
      workspace === undefined ||
      workspaceTier(workspace) === 'apps' ||
      workspace.manifest['language'] !== 'typescript'
    )
      return true;
    const dir = workspace.path;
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
