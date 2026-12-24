import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import { executionDigest } from '@platform/deterministic-scenario-shared/outcome';
import {
  readReplay,
  replayScenario,
  scenarioReplay,
} from '@platform/deterministic-scenario-shared/replay';
import { ScenarioError } from '@platform/deterministic-scenario-shared/system-script';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { runFeature } from '@platform/gherkin-server/bun-test';
import type { WorldLifecycle } from '@platform/gherkin-shared/registry';
import { setWorld } from '@platform/gherkin-shared/registry';
import { regressionCase } from '@platform/regression-testing-harness/regression-case';
import { replayRegressionCase } from '@platform/regression-testing-harness/regression-replay';

export async function loadStory(
  packageName: string,
  featureUri: string,
  story: string,
  edit: (source: string) => string = (source) => source
) {
  const cases = new Map<string, () => Promise<void>>();
  runFeature(
    edit(
      await Bun.file(
        new URL(`../../../../${featureUri}`, import.meta.url)
      ).text()
    ),
    { packageName, featureUri, tags: '' },
    (name, run) => cases.set(name, run)
  );
  return () => present(cases.get(story), story)();
}

export async function recordFeature<World>({
  run,
  lifecycle,
  reset,
  script,
}: {
  readonly run: () => Promise<void>;
  readonly lifecycle: WorldLifecycle<World>;
  readonly reset: () => void;
  readonly script: (world: World) => {
    readonly finish: () => Promise<ScenarioOutcome>;
  };
}): Promise<ScenarioOutcome> {
  const results: ScenarioOutcome[] = [];
  setWorld<World>({
    ...lifecycle,
    async dispose(world) {
      await lifecycle.dispose(world);
      results.push(await script(world).finish());
    },
  });
  try {
    await run();
    return present(results[0], 'the recorded feature');
  } catch (error) {
    if (error instanceof ScenarioError) return error.outcome;
    throw error;
  } finally {
    reset();
  }
}

export async function expectSameReplay(
  target: ScenarioTarget,
  result: ScenarioOutcome
): Promise<void> {
  const { scenario } = readReplay(
    JSON.parse(JSON.stringify(scenarioReplay(result.scenario, null)))
  );
  const replay = await replayScenario(target, scenario, null);
  expect(executionDigest(replay)).toBe(executionDigest(result));
  expect(replay.decisions).toEqual(result.decisions);
  expect(replay.checks).toEqual(result.checks);
}

export async function expectRegression(
  summary: string,
  result: ScenarioOutcome,
  broken: ScenarioTarget,
  fixed: ScenarioTarget
): Promise<void> {
  const failure = present(result.failure, 'a failed example');
  const known = regressionCase({
    id: 'after-recovery',
    summary,
    issue: null,
    invariant: failure.invariant,
    failedAt: 'a'.repeat(40),
    minimumSteps: result.scenario.steps.length,
    replay: scenarioReplay(result.scenario, failure.fingerprint),
  });
  expect((await replayRegressionCase(known, [broken], null)).status).toBe(
    'returned'
  );
  expect((await replayRegressionCase(known, [fixed], null)).status).toBe(
    'holds'
  );
}

export async function expectFailedThen(
  target: ScenarioTarget,
  run: () => Promise<void>,
  then: string
) {
  try {
    await run();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    expect(error.message).toContain(`✗ ${then}  (line `);
    const line = error.message
      .split('\n')
      .find((text) => text.trim().startsWith('{"schema":"scenario-replay"'));
    const { scenario, fingerprint } = readReplay(
      JSON.parse(present(line, 'replay for a failed Then'))
    );
    expect(fingerprint).toBeNull();
    const replay = await replayScenario(target, scenario, null);
    expect(replay.failure).toBeNull();
    expect(replay.commands.skipped).toBe(0);
    return scenario;
  }
  throw new Error('expected the mistaken Then to fail');
}
