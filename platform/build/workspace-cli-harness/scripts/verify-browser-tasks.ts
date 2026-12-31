const BROWSER_TASKS = new Set([
  '@product/experience-coverage-harness#test',
  '@platform/ui-testing-bun-webview-server#test',
  '@product/storybook-harness#storybook:test',
  '@product/storybook-harness#storybook:partition',
  '@product/storybook-harness#storybook:mcp:test',
]);

export function browserTask(taskId: string): boolean {
  return (
    BROWSER_TASKS.has(taskId) ||
    taskId.startsWith('@apps/stack#test:release-journeys:') ||
    taskId.startsWith('@product/storybook-harness#ci:storybook:')
  );
}

export function solverTask(taskId: string): boolean {
  return (
    taskId === '@platform/sign-in-harness#test' ||
    taskId === '@platform/quint-server#test' ||
    taskId.includes('#verify:models')
  );
}
