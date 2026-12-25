import { expect, test } from 'bun:test';
import { bindingExecutionProblems } from './spec-execution';

test.each([
  "import { openRun as open } from '@platform/test-runtime-shared/run';",
  "import type { Run } from '@platform/test-runtime-shared/run-types';",
  "import { defineSystem } from '@platform/test-runtime-shared/define-system';",
  'await app.run({seed: 1})',
  "await app['run']({seed})",
])('reject a direct simulation binding in %s', (code) => {
  const problems = bindingExecutionProblems('steps/index.ts', '\n' + code);
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain('steps/index.ts:2');
});

test('steps can open a target and describe a run in text', () => {
  expect(
    bindingExecutionProblems(
      'steps/world.ts',
      `
    // app.run is a kernel API
    const script = await target.open(exampleSetup(ctx.testId));
    await script.apply(type, "user.run()");
    await run();
    await database.run(statement);
  `
    )
  ).toEqual([]);
});
