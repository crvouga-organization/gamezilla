import { expect, test } from 'bun:test';
import { browserTask, solverTask } from './verify-browser-tasks';
import { workflow } from './verify-workflow-fixture';

// regression: storybook-shard-missing-renderer
// regression: storybook-shard-missing-pinned-renderer
test('hosted browser checks install the pinned renderer', () => {
  for (const name of [
    'verify-component-diagnostics',
    'verify-browser-journeys',
    'verify-unit-tests',
    'verify-contracts',
  ]) {
    expect(
      Object.values(workflow(name + '.yml').jobs)[0]?.steps?.some(
        (step) => step.uses === './.github/actions/visual-renderer'
      )
    ).toBe(true);
  }
  expect(browserTask('@product/storybook-harness#ci:storybook:0')).toBe(true);
  expect(browserTask('@product/experience-coverage-harness#test')).toBe(true);
  expect(browserTask('@product/storybook-harness#storybook:coverage')).toBe(
    false
  );
});

// regression: auth-shard-missing-solver
test('auth solver regressions have the pinned model tools', () => {
  expect(solverTask('@platform/sign-in-harness#test')).toBe(true);
  expect(solverTask('@platform/quint-server#test')).toBe(true);
  expect(solverTask('@product/auth-client#test')).toBe(false);
  const setup = Object.values(
    workflow('verify-unit-tests.yml').jobs
  )[0]?.steps?.find((step) => step.uses === './.github/actions/setup');
  expect(setup?.with?.['tools']?.split(' ')).toEqual(
    expect.arrayContaining(['http:apalache', 'java'])
  );
});
