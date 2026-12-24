const STAGES = new Set(['pr', 'release', 'nightly']);

export const PR_ROOT_TASKS: readonly string[] = [
  '@platform/workspace-cli-harness#verify:root-lint',
  '@platform/workspace-cli-harness#ci:syncpack',
  '@platform/workspace-cli-harness#ci:workspace-lifecycle',
  '@platform/workspace-cli-harness#ci:cache-hygiene',
  '@platform/workspace-cli-harness#ci:package-names',
  '@platform/workspace-cli-harness#ci:technology-footprint',
  '@platform/workspace-cli-harness#ci:conformance',
  '@platform/workspace-cli-harness#verify:workflow-security',
  '@platform/workspace-cli-harness#verify:holdouts',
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
  '@apps/stack#verify:worker-retirement',
  '@apps/stack#verify:bundle-budget',
  '@apps/stack#verify:worker-bundle',
  '@product/app-shell-server#verify:schema-evolution',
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
  const tasks = catalog.filter(
    (task) =>
      task.startsWith('@apps/stack#verify:') ||
      [
        '@product/infra-server#verify:repository-policy',
        '@product/app-shell-server#verify:schema-evolution',
        '@platform/workspace-cli-harness#ci:audit',
        '@platform/workspace-cli-harness#verify:workflow-security',
        '@platform/workspace-cli-harness#verify:holdouts',
        '@platform/workspace-cli-harness#verify:secrets',
        '@platform/workspace-cli-harness#verify:actionlint',
      ].includes(task)
  );
  return [
    ...tasks,
    '@apps/stack#test:release-journeys:critical',
    '@apps/api#test',
    '@product/billing-harness#test',
    '@product/permissions-harness#test',
    '@product/infra-server#test',
    '@platform/db-seed-shared#test',
    '@platform/sign-in-harness#test',
  ];
}
