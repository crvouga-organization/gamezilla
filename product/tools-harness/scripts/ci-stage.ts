const STAGES = new Set(['pr', 'release', 'nightly']);

export const PR_ROOT_TASKS: readonly string[] = [
  '@product/tools-harness#verify:root-lint',
  '@product/tools-harness#ci:syncpack',
  '@product/tools-harness#ci:workspace-lifecycle',
  '@product/tools-harness#ci:cache-hygiene',
  '@product/tools-harness#ci:package-names',
  '@product/tools-harness#ci:technology-footprint',
  '@product/tools-harness#ci:conformance',
  '@product/tools-harness#verify:workflow-security',
  '@product/tools-harness#verify:holdouts',
];

export const PR_TASKS: readonly string[] = [
  ...PR_ROOT_TASKS,
  'tc',
  'lint',
  'test',
  'test:unit:1',
  'test:unit:2',
  '@apps/product#verify:worker-retirement',
  '@apps/product#verify:bundle-budget',
  '@apps/product#verify:worker-bundle',
  '@product/runtime-server#verify:schema-evolution',
  '@product/tools-harness#verify:secrets',
  '@product/tools-harness#verify:actionlint',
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
      (task) => !task.startsWith('@platform/ui-harness#ci:storybook:')
    );
    return stage === 'nightly'
      ? [...filtered, '@platform/ui-harness#storybook:coverage']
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
      task.startsWith('@apps/product#verify:') ||
      [
        '@product/infra-server#verify:repository-policy',
        '@product/runtime-server#verify:schema-evolution',
        '@product/tools-harness#ci:audit',
        '@product/tools-harness#verify:workflow-security',
        '@product/tools-harness#verify:holdouts',
        '@product/tools-harness#verify:secrets',
        '@product/tools-harness#verify:actionlint',
      ].includes(task)
  );
  return [
    ...tasks,
    '@apps/product#test:release-journeys:critical',
    '@apps/product-api#test',
    '@product/billing-harness#test',
    '@product/permissions-harness#test',
    '@product/infra-server#test',
    '@platform/db-migrate-shared#test',
    '@platform/auth-harness#test',
  ];
}
