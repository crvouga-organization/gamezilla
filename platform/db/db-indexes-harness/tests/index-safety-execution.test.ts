import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  INDEX_SAFETY_TARGET,
  indexSafety,
  resumeSafetyReconcile,
  runSafetyPlan,
  runSafetyReconcile,
  selectBuildFault,
  selectSafetyFixture,
  setRunBudget,
  setWriteInterruption,
} from '@platform/db-indexes-harness/index-safety-system';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import { executionDigest } from '@platform/deterministic-scenario-shared/outcome';
import {
  IncompatibleReplay,
  readReplay,
  replayScenario,
  scenarioReplay,
} from '@platform/deterministic-scenario-shared/replay';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { ScenarioError } from '@platform/deterministic-scenario-shared/system-script';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { exploratoryScenarios } from '@platform/exploratory-testing-shared/exploratory-scenarios';
import { planExploration } from '@platform/exploratory-testing-shared/strategies';
import { runFeature } from '@platform/gherkin-server/bun-test';
import { setWorld } from '@platform/gherkin-shared/registry';
import { regressionCase } from '@platform/regression-testing-harness/regression-case';
import { replayRegressionCase } from '@platform/regression-testing-harness/regression-replay';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { createRng } from '@platform/test-runtime-shared/rng';
import { indexLifecycle } from './steps/indexing.steps';

const INDEX_SAFETY = indexSafety('storage/index-safety');

const directory = new URL('../../specs/', import.meta.url);
const examples = new Map<string, () => Promise<void>>();
const mistaken = new Map<string, () => Promise<void>>();
for (const file of [
  ...new Bun.Glob('*.feature').scanSync(directory.pathname),
].sort()) {
  const featureUri = `platform/db/specs/${file}`;
  const source = await Bun.file(new URL(file, directory)).text();
  const options = {
    packageName: '@platform/db-indexes-harness',
    featureUri,
    tags: '',
  };
  runFeature(source, options, (name, run) => examples.set(name, run));
  if (file === 'budgets.feature')
    runFeature(
      source.replace(
        'the run budget is 10 milliseconds',
        'the run budget is 9 milliseconds'
      ),
      options,
      (name, run) => mistaken.set(name, run)
    );
}

async function tell(
  run: () => Promise<void>,
  target = INDEX_SAFETY_TARGET
): Promise<ScenarioOutcome> {
  const outcomes: ScenarioOutcome[] = [];
  const lifecycle = indexLifecycle(target);
  setWorld({
    ...lifecycle,
    async dispose(world) {
      await lifecycle.dispose(world);
      outcomes.push(await world.finish());
    },
  });
  try {
    await run();
    return present(outcomes[0], 'the recorded feature');
  } catch (error) {
    if (error instanceof ScenarioError) return error.outcome;
    throw error;
  } finally {
    setWorld(indexLifecycle());
  }
}

test('each index feature records its exact commands and invariant checks for replay', async () => {
  expect(examples.size).toBeGreaterThan(0);
  for (const [name, run] of examples) {
    const first = await tell(run);
    expect(first.failure, name).toBeNull();
    const { scenario } = readReplay(
      JSON.parse(JSON.stringify(scenarioReplay(first.scenario, null)))
    );
    expect(scenario.steps.length, name).toBeGreaterThan(1);
    if (name === 'The thirty-day window has an exact boundary — 30 days') {
      expect(scenario.steps[1]).toEqual({
        action: 'elapse',
        args: [30 * 86_400_000],
      });
      expect(first.virtualMs).toBe(30 * 86_400_000);
    }
    for (const invariant of INDEX_SAFETY.invariants)
      expect(first.checks[invariant.id], name).toBe(
        invariant.timing === 'step' ? scenario.steps.length + 1 : 1
      );
    const replay = await replayScenario(INDEX_SAFETY_TARGET, scenario, null);
    expect(executionDigest(replay), name).toBe(executionDigest(first));
    expect(replay.checks, name).toEqual(first.checks);
  }
}, 30_000);

test('a recovery defect after the Then is caught by the feature, mutation and regression', async () => {
  const target = systemTarget({
    ...INDEX_SAFETY,
    settle: async (probe) => {
      await INDEX_SAFETY.settle?.(probe);
      probe.surface.db.externalDropIndex('ix_notes_title');
    },
  });
  const summary = 'A build exceeding the deadline remains unfinished';
  const result = await tell(present(examples.get(summary), summary), target);
  const failure = present(result.failure, 'the loss of the protected index');
  expect(failure).toMatchObject({
    phase: 'settle',
    invariant: 'index-safety.ownership',
  });
  const known = regressionCase({
    id: 'index-lost-on-recovery',
    summary,
    issue: null,
    invariant: failure.invariant,
    failedAt: 'a'.repeat(40),
    minimumSteps: result.scenario.steps.length,
    replay: scenarioReplay(result.scenario, failure.fingerprint),
  });
  expect((await replayRegressionCase(known, [target], null)).status).toBe(
    'returned'
  );
  expect(
    (await replayRegressionCase(known, [INDEX_SAFETY_TARGET], null)).status
  ).toBe('holds');
  const rng = createRng(42);
  const plan = planExploration('mutation', {
    target,
    rng,
    seen: new Map(),
    corpus: [result.scenario],
  });
  const draw = gen(
    exploratoryScenarios(target, { ...plan, maxSteps: 4 }, null)
  );
  for (let i = 0; i < 32; i++) {
    const next = await draw(rng).execute();
    if (next.scenario.steps.length <= result.scenario.steps.length) continue;
    const prefix = next.scenario.steps.slice(0, result.scenario.steps.length);
    if (JSON.stringify(prefix) !== JSON.stringify(result.scenario.steps))
      continue;
    expect(next.failure?.fingerprint).toBe(failure.fingerprint);
    return;
  }
  throw new Error('the mutation did not continue the example');
});

test('invalid fixture names and write boundaries cannot enter a recording', async () => {
  await using script = await INDEX_SAFETY_TARGET.open(
    exampleSetup('invalid arguments')
  );
  await expect(
    script.apply(selectSafetyFixture, 'unknown')
  ).rejects.toBeInstanceOf(IncompatibleReplay);
  await script.apply(selectSafetyFixture, 'mixed reconciliation');
  await expect(
    script.apply(setWriteInterruption, 0, true)
  ).rejects.toBeInstanceOf(IncompatibleReplay);
  expect((await script.finish()).scenario.steps).toHaveLength(1);
});

test('maintenance can replan after interruption and start a new cycle', async () => {
  await using script = await INDEX_SAFETY_TARGET.open(
    exampleSetup('maintenance')
  );
  await script.apply(selectSafetyFixture, 'mixed reconciliation');
  await script.apply(runSafetyPlan);
  await script.apply(setWriteInterruption, 1, true);
  await script.apply(runSafetyReconcile);
  await script.apply(runSafetyPlan);
  await script.apply(resumeSafetyReconcile);
  await script.apply(selectSafetyFixture, 'expired retirement');
  await script.apply(runSafetyPlan);
  await script.apply(runSafetyReconcile);
  expect(await script.read((s) => s.db.getOwnedIndexNames())).toEqual([]);
  const first = await script.finish();
  expect(first.failure).toBeNull();
  expect(
    executionDigest(
      await replayScenario(INDEX_SAFETY_TARGET, first.scenario, null)
    )
  ).toBe(executionDigest(first));
});

test('every offered build outcome and persisted write boundary fires on replay', async () => {
  for (const [fixture, count] of [
    ['new build', 5],
    ['mixed reconciliation', 10],
  ] as const) {
    await using script = await INDEX_SAFETY_TARGET.open(exampleSetup(fixture));
    await script.apply(selectSafetyFixture, fixture);
    await script.apply(runSafetyReconcile);
    await script.apply(resumeSafetyReconcile);
    const base = await script.finish();
    expect(base.failure).toBeNull();
    const report = await exploreFaults({
      target: INDEX_SAFETY_TARGET,
      base,
      maxReplays: count,
      expired: () => false,
      limits: null,
    });
    expect(report.failures.map((o) => o.failure)).toEqual([]);
    expect(report).toMatchObject({ candidates: count, fired: count });
  }
});

test('a build fault waits for a funded build and fires only once', async () => {
  await using script = await INDEX_SAFETY_TARGET.open(exampleSetup('delayed'));
  await script.apply(selectBuildFault, 'crash invalid build');
  await script.apply(runSafetyPlan);
  await script.apply(setRunBudget, 1);
  await script.apply(runSafetyReconcile);
  await script.apply(setRunBudget, 60_000);
  await script.apply(runSafetyReconcile);
  await script.apply(resumeSafetyReconcile);
  const result = await script.finish();
  expect(result.failure).toBeNull();
  const empty = { 'select-build-fault': [], 'set-write-interruption': [] };
  for (const [i, entry] of result.timeline.entries()) {
    if (i === 5)
      expect(entry.sites?.[selectBuildFault.name]).toMatchObject([
        { args: ['crash invalid build'], fired: true },
      ]);
    else expect(entry.sites).toEqual(empty);
  }
});

test('planning and recovery never fire an armed write interruption', async () => {
  await using script = await INDEX_SAFETY_TARGET.open(
    exampleSetup('no writes')
  );
  await script.apply(selectSafetyFixture, 'mixed reconciliation');
  await script.apply(setWriteInterruption, 5, true);
  await script.apply(runSafetyPlan);
  await script.apply(resumeSafetyReconcile);
  const result = await script.finish();
  expect(result.failure).toBeNull();
  for (const { sites } of result.timeline)
    expect(sites?.[setWriteInterruption.name]).toEqual([]);
});

test('a failed Then carries the replay from before recovery', async () => {
  const name = 'A build fitting the deadline starts';
  try {
    await present(mistaken.get(name), name)();
    throw new Error('the build exceeded its deadline');
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    expect(error.message).toContain(
      'Then exactly one valid desired index exists'
    );
    const line = error.message
      .split('\n')
      .find((text) => text.trim().startsWith('{"schema":"scenario-replay"'));
    const { scenario, fingerprint } = readReplay(
      JSON.parse(present(line, 'the feature replay'))
    );
    expect(fingerprint).toBeNull();
    expect(scenario.steps[1]?.args).toEqual([9]);
    const replayed = await replayScenario(INDEX_SAFETY_TARGET, scenario, null);
    expect(replayed.failure).toBeNull();
    expect(replayed.observed).toMatchObject({ writes: 0, remaining: 1 });
  }
});
