import { isJsonRecord, jsonField, jsonString } from './json-fields';
import type { RunSummary } from './verify-budget';
import type { VerifyPlan } from './verify-shards';

export function timingSensitiveTask(taskId: string): boolean {
  return (
    taskId.startsWith('@apps/product-ts#test:release-journeys:') ||
    taskId === '@pkgs/chess-board-root-harness-ts#test:contract'
  );
}

export type ExecutionBatch = {
  readonly ids: readonly string[];
  readonly env: NodeJS.ProcessEnv;
};

function withPrerequisites(
  roots: readonly string[],
  ids: readonly string[],
  tasks: VerifyPlan['tasks']
): string[] {
  const dependencies = new Map(
    tasks.map((task) => [task.taskId, task.dependencies])
  );
  const reached = new Set(roots);
  for (const id of reached)
    for (const dependency of dependencies.get(id) ?? [])
      reached.add(dependency);
  return ids.filter((id) => reached.has(id));
}

export function executionBatches(
  ids: readonly string[],
  tasks: VerifyPlan['tasks'],
  env: NodeJS.ProcessEnv
): ExecutionBatch[] {
  const alone = ids.filter(timingSensitiveTask);
  if (alone.length === 0 || Number(env['TURBO_CONCURRENCY'] ?? '16') <= 1)
    return [{ ids, env }];
  const shared = ids.filter((id) => !timingSensitiveTask(id));
  return [
    ...(shared.length > 0 ? [{ ids: shared, env }] : []),
    {
      ids: withPrerequisites(alone, ids, tasks),
      env: { ...env, TURBO_CONCURRENCY: '1' },
    },
  ];
}

function replayed(task: unknown): boolean {
  return (
    isJsonRecord(task) &&
    jsonString(jsonField(task['cache'], 'status')) === 'HIT'
  );
}

export function mergeRunSummaries(
  earlier: RunSummary | null,
  later: RunSummary | null
): RunSummary | null {
  if (earlier === null) return later;
  if (later === null) return earlier;
  const merged = new Map<unknown, unknown>();
  for (const task of [...(earlier.tasks ?? []), ...(later.tasks ?? [])]) {
    const id = jsonField(task, 'taskId');
    if (!merged.has(id) || !replayed(task)) merged.set(id, task);
  }
  return { tasks: [...merged.values()] };
}
