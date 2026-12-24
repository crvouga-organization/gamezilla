import { expect, test } from 'bun:test';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import { DEPENDS_ON_THE_MACHINE } from '../src/errands';
import { appTarget } from '../src/targets';
import { INNOCENT } from './app-defects';
import { brokenIn } from './defect-checks';

type Command = CatalogAction<ProductHarness>;

type Runtime = ProductHarness['runtime'];

const CLOSING: Scenario = {
  ...INNOCENT.friends,
  steps: [
    { action: 'closeApp', args: ['alice'] },
    { action: 'openApp', args: ['alice'] },
    { action: 'reloadApp', args: ['bob'] },
    { action: 'searchFor', args: ['bob', 'alice'] },
  ],
};

function runningOn(
  change: (runtime: Runtime) => Partial<Runtime>
): (command: Command) => Command {
  return (command) => ({
    ...command,
    act: async (s, ...args) => {
      const { runtime } = s;
      s.runtime = { ...runtime, ...change(runtime) };
      try {
        await command.act(s, ...args);
      } finally {
        s.runtime = runtime;
      }
    },
  });
}

function closingReports(problem: Error): (command: Command) => Command {
  return runningOn((runtime) => ({
    restartActor: async (id) => {
      await runtime.restartActor(id);
      throw problem;
    },
  }));
}

function measured(name: string): Error {
  return Object.assign(new Error('seen on a busy machine'), { name });
}

test.each(Object.keys(DEPENDS_ON_THE_MACHINE))(
  'a journey goes on after an app closes with a %s',
  async (name) => {
    const target = appTarget({ alter: closingReports(measured(name)) });
    expect(await brokenIn(target, CLOSING)).toBe('nothing');
  }
);

test.each(Object.keys(DEPENDS_ON_THE_MACHINE))(
  'a %s in the middle of a gesture ends the journey under its own name',
  async (name) => {
    const target = appTarget({
      alter: runningOn(() => ({
        launchActor: () => Promise.reject(measured(name)),
      })),
    });
    const { failure } = await replayScenario(target, CLOSING, null);
    expect(failure).toMatchObject({ invariant: null, errorName: name });
  }
);

test('any other error while an app closes counts', async () => {
  const target = appTarget({
    alter: closingReports(new Error('the browser is gone')),
  });
  expect(await brokenIn(target, CLOSING)).toBe('app.offered-actions-finish');
});
