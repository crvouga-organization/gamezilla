import { UNIT_PART_TASKS } from './test-parts';
import { workspace } from './workspace-tools';

const STAGES = new Set(['pr', 'release', 'nightly']);

export const PR_ROOT_TASKS: readonly string[] = [
  '@platform/workspace-cli-harness#verify:root-lint',
  '@platform/workspace-cli-harness#ci:syncpack',
  '@platform/workspace-cli-harness#ci:workspace-lifecycle',
  '@platform/workspace-cli-harness#ci:cache-hygiene',
  '@platform/workspace-cli-harness#ci:package-names',
  '@platform/workspace-cli-harness#ci:technology-footprint',
  ...workspace.verification.prRoot,
  '@platform/workspace-cli-harness#verify:workflow-security',
  '@platform/workspace-cli-harness#verify:holdouts',
];

export const PR_TASKS: readonly string[] = [
  ...PR_ROOT_TASKS,
  'tc',
  'lint',
  'test',
  ...UNIT_PART_TASKS,
  ...workspace.verification.prPackages,
  '@platform/workspace-cli-harness#verify:secrets',
  '@platform/workspace-cli-harness#verify:actionlint',
];

export function ciStageTasks(
  catalog: readonly string[],
  stage: string | undefined,
  visualMatrix = false
): readonly string[] {
  if (stage !== undefined && stage !== '' && !STAGES.has(stage))
    throw new Error(`Unknown CI stage: ${stage}`);
  if (stage === 'release' || (stage === 'nightly' && visualMatrix)) {
    const filtered = catalog.filter(
      (task) => !task.startsWith('@product/storybook-harness#ci:storybook:')
    );
    return stage === 'nightly'
      ? [...filtered, '@product/storybook-harness#storybook:coverage']
      : filtered;
  }
  return stage === 'pr'
    ? catalog.filter((task) => PR_TASKS.includes(task))
    : catalog;
}

export function isBlockingCiTask(
  id: string,
  catalog: readonly string[]
): boolean {
  return (
    catalog.includes(id) || catalog.includes(id.slice(id.indexOf('#') + 1))
  );
}

export function deploymentTasks(catalog: readonly string[]): readonly string[] {
  const { deploymentPrefix, deploymentChecks, deploymentTests } =
    workspace.verification;
  const tasks = catalog.filter(
    (task) =>
      task.startsWith(deploymentPrefix) || deploymentChecks.includes(task)
  );
  return [...tasks, ...deploymentTests];
}
