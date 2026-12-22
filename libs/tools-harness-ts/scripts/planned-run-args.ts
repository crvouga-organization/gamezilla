// @io-wall-ok process
import { batchableUnitTasks } from '@libs/harness-ts/pr-shard-balance';
import type { Change } from './pr-selection';
import type { RunPlan } from './turbo-preflight';
import { configureTypeBatch, sharedTypeChecks } from './type-batch-plan';
import { configureBatches, unitAssignments } from './unit-batch';

export function plannedRunArgs(
  plan: RunPlan,
  changes: readonly Change[] | undefined,
  options: { readonly root: string; readonly env: NodeJS.ProcessEnv }
): string[] {
  const { root, env } = options;
  const { ids, slots } = unitAssignments(batchableUnitTasks(plan.tasks, root));
  if (slots.length)
    process.stdout.write(
      `turbo-ci-run: shared Bun batches for ${ids.size} suites across ${slots.length} Turbo tasks\n`
    );
  const types =
    changes === undefined
      ? []
      : sharedTypeChecks(plan.toExecute, changes, root);
  if (types.length)
    process.stdout.write(
      `turbo-ci-run: one type check for ${types.length} packages this change does not edit\n`
    );
  const shared = new Set([...ids, ...types.map((task) => task.taskId)]);
  return [
    'run',
    ...plan.toExecute
      .map((task) => task.taskId)
      .filter((taskId) => !shared.has(taskId)),
    ...configureBatches(slots, env),
    ...configureTypeBatch(types, changes ?? [], env),
  ];
}
