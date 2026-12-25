import '@product/test-world-harness/preload';
import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { executionDigest } from '@platform/deterministic-scenario-shared/outcome';
import {
  readReplay,
  replayScenario,
  scenarioReplay,
} from '@platform/deterministic-scenario-shared/replay';
import { ScenarioError } from '@platform/deterministic-scenario-shared/system-script';
import { featureExamples, runFeature } from '@platform/gherkin-server/bun-test';
import { stepsFor } from '@platform/gherkin-shared/registry';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineProperty } from '@platform/test-runtime-shared/define-property';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import { registeredFeatureTarget } from '@product/test-world-harness/feature-targets';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';
import { composeHarnessSlices } from '@product/test-world-harness/slices';
import { harnessExample } from '@product/test-world-harness/spec-target';
import {
  type HarnessWorld,
  settingUp,
  useHarnessWorld,
} from '@product/test-world-harness/spec-world';

const options = {
  packageName: '@product/test-world-harness',
  featureUri: 'specs/test/feature-target.feature',
  tags: '',
};
const source = `Feature: A bound application example
  Scenario: A closure runs in its own world
    Given the example starts with
      | value |
      | 7     |
    And the original description is
      """
      counter
      """
    When the example waits 25 ms
    Then the new value is 32
`;

const events: string[] = [];
const { Given, When, Then } = stepsFor<HarnessWorld>();
Given('the example starts with', (w, rows: readonly string[][]) => {
  expect(settingUp(w)).toBe(true);
  expect(w.memo.size).toBe(1);
  w.memo.set('value', Number(rows[1]?.[0]));
});
Given('the original description is', (w, description: string) => {
  expect(settingUp(w)).toBe(true);
  expect(description).toBe('counter');
});
When('the example waits {int} ms', async (w, ms: number) => {
  expect(settingUp(w)).toBe(false);
  const now = (s: ProductHarness) => s.session.ports.clock.now();
  const started = await w.s.read(now);
  await w.s.apply(
    defineAction({
      name: 'invokeGesture',
      act: (s: ProductHarness, gesture: () => void) => {
        for (const n of [1, 2, 3])
          s.session.scheduler.schedule(() => {
            events.push(`timer-${String(n)}`);
          }, started + ms);
        gesture();
      },
    }),
    () => events.push('gesture')
  );
  await w.s.until(now, { stepMs: ms, pred: (value) => value >= started + ms });
  w.memo.set(
    'value',
    Number(w.memo.get('value')) + (await w.s.read(now)) - started
  );
});
Then('the new value is {int}', (w, expected: number) => {
  events.push('assert');
  expect(w.memo.get('value')).toBe(expected);
});

const afterScenario = defineAction({
  name: 'closeSearch',
  act: (s: ProductHarness) => {
    expect(s.harness.serverIds().length).toBeGreaterThan(0);
    events.push('cleanup');
  },
});

function binding(broken: boolean) {
  const composition = composeHarnessSlices('feature-test', []);
  const system = defineProductSystem({
    ...composition,
    properties: [
      defineProperty({
        name: 'searchDoesNotHang',
        check: (_s: ProductHarness, _model, action) => {
          if (broken && action?.name === 'invokeGesture')
            throw new Error('planted stuck search');
        },
      }),
    ],
  });
  return {
    system: Object.assign(system, { afterScenario }),
    observe: () => () => {
      events.push('diagnostics');
    },
    matches: (ctx: HarnessWorld['ctx']) =>
      ctx.featureUri === options.featureUri,
  };
}

const example = present(
  featureExamples(source, options)[0],
  'a trusted example'
);
const { ctx, steps } = example;
const cases: (() => Promise<void>)[] = [];
runFeature(source, options, (_name, run) => cases.push(run));

test(
  'one feature, including tables, closures, assertions and virtual time, replays in a fresh app',
  async () => {
    events.length = 0;
    const { open } = harnessExample(binding(false), ctx, steps);
    const { script, apply } = await open();
    for (const step of steps) await apply(step);
    const first = await script.finish();
    expect(first.failure).toBeNull();
    expect(first.decisions.schedule.some(({ size }) => size >= 3)).toBe(true);
    expect(first.scenario.decisions?.schedule?.picks).toEqual([]);
    expect(first.scenario.steps).toHaveLength(steps.length);
    expect(first.virtualMs).toBe(25);
    expect(first.checks['app.no-error-screen']).toBeGreaterThan(steps.length);
    expect(first.checks['app.account-menu-stays-in-reach']).toBe(
      first.checks['app.no-error-screen']
    );
    const { scenario } = readReplay(
      JSON.parse(JSON.stringify(scenarioReplay(first.scenario, null)))
    );
    const second = await replayScenario(
      harnessExample(binding(false), ctx, steps).target,
      scenario,
      null
    );
    expect(second.checks).toEqual(first.checks);
    expect(executionDigest(second)).toBe(executionDigest(first));
    const expected = [
      'gesture',
      'timer-1',
      'timer-2',
      'timer-3',
      'assert',
      'cleanup',
      'diagnostics',
    ];
    expect(events).toEqual([...expected, ...expected]);
    events.length = 0;
    const forced = await replayScenario(
      harnessExample(binding(false), ctx, steps).target,
      {
        ...scenario,
        decisions: {
          schedule: { rest: 'first', picks: [{ at: 0, index: 2 }] },
        },
      },
      null
    );
    expect(forced.failure).toBeNull();
    expect(events.slice(1, 4)).toEqual(['timer-3', 'timer-1', 'timer-2']);
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

test(
  'the Gherkin bridge reports the shared property, including a failing action, and still cleans up',
  async () => {
    events.length = 0;
    useHarnessWorld(binding(true));
    const error = await present(cases[0], 'a registered feature')().catch(
      (cause: unknown) => cause
    );
    if (!(error instanceof Error && error.cause instanceof ScenarioError))
      throw error;
    const { scenario, failure } = error.cause.outcome;
    expect(error.message).toContain('planted stuck search');
    expect(failure?.invariant).toBe('app.search-answers');
    expect(scenario.steps).toHaveLength(3);
    const target = present(
      registeredFeatureTarget(example, scenario),
      'registered target'
    );
    const second = await replayScenario(target, scenario, null);
    expect(second.failure?.fingerprint).toBe(failure?.fingerprint);
    expect(events).toEqual([
      'gesture',
      'cleanup',
      'diagnostics',
      'gesture',
      'cleanup',
      'diagnostics',
    ]);
    expect(
      registeredFeatureTarget(example, { ...scenario, fidelity: 'localhost' })
    ).toBeNull();
    expect(
      registeredFeatureTarget(example, {
        ...scenario,
        steps: [{ action: '1. Given an untrusted step', args: [] }],
      })
    ).toBeNull();
    const changed = present(
      featureExamples(source.replace('counter', 'other'), options)[0],
      'edited example'
    );
    expect(registeredFeatureTarget(changed, scenario)).toBeNull();
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

test(
  'a failing Then stays in the recording and fails again in a fresh world',
  async () => {
    events.length = 0;
    const changed = present(
      featureExamples(source.replace('value is 32', 'value is 31'), options)[0],
      'a mistaken expectation'
    );
    const { target, open } = harnessExample(
      binding(false),
      changed.ctx,
      changed.steps
    );
    const { apply, script } = await open();
    await using _script = script;
    const failure = await (async () => {
      for (const step of changed.steps) await apply(step);
    })().catch((cause: unknown) => cause);
    if (!(failure instanceof ScenarioError))
      throw new Error('the Then must fail', { cause: failure });
    const first = failure.outcome;
    expect(first.failure?.action).toContain('Then the new value is 31');
    expect(first.scenario.steps).toHaveLength(changed.steps.length);
    const second = await replayScenario(target, first.scenario, null);
    expect(second.failure?.fingerprint).toBe(first.failure?.fingerprint);
    expect(events.filter((entry) => entry === 'assert')).toHaveLength(2);
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);
