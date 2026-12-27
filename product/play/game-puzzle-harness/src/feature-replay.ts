import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import {
  executionDigest,
  type ScenarioOutcome,
} from '@platform/deterministic-scenario-shared/outcome';
import {
  readReplay,
  replayScenario,
  scenarioReplay,
} from '@platform/deterministic-scenario-shared/replay';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import type {
  SystemDefinition,
  SystemInvariant,
} from '@platform/deterministic-scenario-shared/system-definition';
import {
  ScenarioError,
  type SystemScript,
} from '@platform/deterministic-scenario-shared/system-script';
import {
  type SystemTarget,
  systemTarget,
} from '@platform/deterministic-scenario-shared/system-target';
import { runFeature } from '@platform/gherkin-server/bun-test';
import { createRng } from '@platform/test-runtime-shared/rng';

type Example<S> = {
  readonly definition: SystemDefinition<S>;
  readonly target: SystemTarget<S>;
  readonly useWorld: (target: SystemTarget<S>) => void;
  readonly source: string;
  readonly featureUri: string;
  readonly packageName: string;
  readonly story: string;
  readonly actions: readonly string[];
};

function recordedStory<S>(example: Example<S>) {
  const { source, featureUri, packageName, story, useWorld } = example;
  const cases = new Map<string, () => Promise<void>>();
  runFeature(source, { packageName, featureUri, tags: '' }, (name, run) =>
    cases.set(name, run)
  );
  return async (target: SystemTarget<S>): Promise<ScenarioOutcome> => {
    const scripts: SystemScript<S>[] = [];
    useWorld({
      ...target,
      open: async (setup) => {
        const script = await target.open(setup);
        scripts.push(script);
        return script;
      },
    });
    try {
      await present(cases.get(story), story)();
      expect(scripts).toHaveLength(1);
      return await present(
        scripts[0],
        'the example opened the target'
      ).finish();
    } finally {
      useWorld(example.target);
    }
  };
}

function planted<S>(
  definition: SystemDefinition<S>,
  basis: string
): SystemTarget<S> {
  const check: SystemInvariant<S> = {
    id: 'test.planted-after-puzzle-action',
    contract: 'Deliberately reject any action after the feature assertions.',
    basis,
    evidence: 'the first action',
    scope: 'this example',
    domain: 'test-infrastructure',
    guarantee: 'safety',
    timing: 'settled',
    trust: 'proven',
    severity: 'high',
    needs: [],
    check: ({ timeline }) => {
      if (timeline.length > 0)
        throw new BrokenContract('Planted failure', timeline[0]?.action ?? '');
    },
  };
  return systemTarget({
    ...definition,
    invariants: [...definition.invariants, check],
  });
}

export function puzzleFeatureReplay<S>(example: Example<S>): void {
  const story = recordedStory(example);
  const { target, definition } = example;
  test('the feature records its real actions for deterministic replay', async () => {
    const result = await story(target);
    expect(result.failure).toBeNull();
    expect(result.scenario.target).toBe(target.id);
    expect(result.scenario.steps.map((step) => step.action)).toEqual([
      ...example.actions,
    ]);
    for (const { id, timing } of target.invariants)
      expect(result.checks[id]).toBe(
        timing === 'step' ? result.scenario.steps.length + 1 : 1
      );
    const serialized = JSON.stringify(scenarioReplay(result.scenario, null));
    const { scenario } = readReplay(JSON.parse(serialized));
    const played = await replayScenario(target, scenario, null);
    expect(played.failure).toBeNull();
    expect(played.checks).toEqual(result.checks);
    expect(executionDigest(played)).toBe(executionDigest(result));
  }, 30_000);

  test('a proven rule fails the feature, replay and a generated walk with the same fingerprint', async () => {
    const faulty = planted(definition, example.featureUri);
    const result = await story(faulty).then(
      () => {
        throw new Error('The feature swallowed a broken contract');
      },
      (error: unknown) => {
        if (error instanceof ScenarioError) return error.outcome;
        throw error;
      }
    );
    const failure = present(
      result.failure,
      'the planted rule must fail the feature'
    );
    expect(failure).toMatchObject({
      kind: 'invariant',
      phase: 'settle',
      invariant: 'test.planted-after-puzzle-action',
    });
    const replayed = await replayScenario(faulty, result.scenario, null);
    expect(replayed.failure?.fingerprint).toBe(failure.fingerprint);
    const generated = await faulty.play(
      exampleSetup(example.story),
      async (session) => {
        const step = await session.propose(
          faulty.actions.map(({ name }) => name),
          createRng(27)
        );
        await session.perform(present(step, 'a generated puzzle action'));
      },
      null
    );
    expect(generated.failure?.fingerprint).toBe(failure.fingerprint);
  }, 30_000);
}
