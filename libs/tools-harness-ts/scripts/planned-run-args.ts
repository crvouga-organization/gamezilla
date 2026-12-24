// @io-wall-ok process

import { batchableUnitTasks } from '@libs/harness-ts/pr-shard-balance';
import type { Change } from './pr-selection';
import type { RunPlan } from './turbo-preflight';
import { configureTypeBatch, sharedTypeChecks } from './type-batch-plan';
import { configureBatches, unitAssignments } from './unit-batch';
import { readWorkspaceModel } from './workspace-model';

type RunContext = {
  readonly restore: boolean;
  readonly changes: readonly Change[] | undefined;
  readonly root: string;
  readonly env: NodeJS.ProcessEnv;
};

function plannedRunArgs(plan: RunPlan, context: RunContext): string[] {
  const { changes, root, env } = context;
  const { ids, slots } = unitAssignments(batchableUnitTasks(plan.tasks, root));
  if (slots.length)
    process.stdout.write(
      `turbo-ci-run: shared Bun batches for ${ids.size} suites across ${slots.length} Turbo tasks\n`
    );
  const types = sharedTypeChecks(plan.toExecute, changes, root);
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
    ...configureTypeBatch(
      types,
      changes,
      env,
      types.length ? readWorkspaceModel(root) : undefined
    ),
  ];
}

export function turboRunArgs(
  fullRunArgs: readonly string[],
  plan: RunPlan | null,
  context: RunContext
): string[] {
  if (context.restore) return [...fullRunArgs, '--continue'];
  if (plan === null) return [...fullRunArgs];
  return plannedRunArgs(plan, context);
}
