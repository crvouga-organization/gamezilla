import { workspace } from './workspace-tools';

const STAGES = new Set(['pr', 'release', 'nightly']);

export const PR_ROOT_TASKS: readonly string[] = [
  '@libs/tools-harness-ts#verify:root-lint',
  '@libs/tools-harness-ts#ci:syncpack',
  '@libs/tools-harness-ts#ci:workspace-lifecycle',
  '@libs/tools-harness-ts#ci:cache-hygiene',
  '@libs/tools-harness-ts#ci:package-names',
  '@libs/tools-harness-ts#ci:technology-footprint',
  ...workspace.verification.prRoot,
  '@libs/tools-harness-ts#verify:workflow-security',
  '@libs/tools-harness-ts#verify:holdouts',
];

export const PR_TASKS: readonly string[] = [
  ...PR_ROOT_TASKS,
  'tc',
  'lint',
  'test',
  'test:unit:1',
  'test:unit:2',
  'test:unit:3',
  'test:unit:4',
  ...workspace.verification.prPackages,
  '@libs/tools-harness-ts#verify:secrets',
  '@libs/tools-harness-ts#verify:actionlint',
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
      (task) => !task.startsWith('@pkgs/ui-root-harness-ts#ci:storybook:')
    );
    return stage === 'nightly'
      ? [...filtered, '@pkgs/ui-root-harness-ts#storybook:coverage']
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
