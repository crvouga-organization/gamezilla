import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { fetchAuth } from '@platform/sign-in-harness/sign-in-events';
import type { SignInWorld } from '@platform/sign-in-harness/sign-in-world';
import {
  SIGN_IN,
  SIGN_IN_TARGET,
  signInDefinition,
  signInSetup,
} from '@platform/sign-in-harness/system';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import { executionDigest } from '@platform/deterministic-scenario-shared/outcome';
import {
  readReplay,
  replayScenario,
  scenarioReplay,
} from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import { ScenarioError } from '@platform/deterministic-scenario-shared/system-script';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { exploratoryScenarios } from '@platform/exploratory-testing-shared/exploratory-scenarios';
import { planExploration } from '@platform/exploratory-testing-shared/strategies';
import { runFeature } from '@platform/gherkin-server/bun-test';
import { setWorld } from '@platform/gherkin-shared/registry';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { createRng } from '@platform/test-runtime-shared/rng';
import { regressionCase } from '@platform/regression-testing-harness/regression-case';
import { replayRegressionCase } from '@platform/regression-testing-harness/regression-replay';
import sql from '@platform/sql-shared/sql';
import './steps/index';
import type { SignInSteps } from './steps/world';
import { signInLifecycle, useSignInWorld } from './steps/world';

const FEATURE = 'product/auth/specs/sign-in-ends.feature';
const STORY = 'A sign-in lasts 29 days';
function storyIn(source: string) {
  const cases = new Map<string, () => Promise<void>>();
  runFeature(
    source,
    {
      packageName: '@platform/sign-in-harness',
      featureUri: FEATURE,
      tags: '',
    },
    (name, run) => cases.set(name, run)
  );
  return () => present(cases.get(STORY), STORY)();
}

const source = await Bun.file(
  new URL(`../../../../${FEATURE}`, import.meta.url)
).text();
const story = storyIn(source);
const pastExpiry = storyIn(
  source.replace('When 29 days pass', 'When 30 days pass')
);

async function tellStory(
  target: typeof SIGN_IN_TARGET
): Promise<ScenarioOutcome> {
  const lifecycle = signInLifecycle(target);
  const outcomes: ScenarioOutcome[] = [];
  setWorld<SignInSteps>({
    ...lifecycle,
    async dispose(world) {
      await lifecycle.dispose(world);
      outcomes.push(await world.s.finish());
    },
  });
  try {
    await story();
    return present(outcomes[0], 'the feature completed');
  } catch (error) {
    if (error instanceof ScenarioError) return error.outcome;
    throw error;
  } finally {
    useSignInWorld();
  }
}

function mutations(target: typeof SIGN_IN_TARGET, base: Scenario) {
  const plan = planExploration('mutation', {
    target,
    rng: createRng(27),
    seen: new Map(),
    corpus: [base],
  });
  const draw = gen(
    exploratoryScenarios(target, { ...plan, maxSteps: 3 }, null)
  );
  const rng = createRng(27);
  return Array.from({ length: 24 }, () => draw(rng));
}

test('the feature records its actions and time for replay and continued exploration', async () => {
  const first = await tellStory(SIGN_IN_TARGET);
  expect(first.failure).toBeNull();
  expect(first.scenario.steps.map((step) => step.action)).toEqual([
    'signIn',
    'elapse',
  ]);
  expect(first.scenario.steps[1]?.args).toEqual([29 * 86_400_000]);
  expect(first.virtualMs).toBe(29 * 86_400_000 + 11 * 60_000);
  for (const invariant of SIGN_IN.invariants)
    expect(first.checks[invariant.id]).toBe(
      invariant.timing === 'step' ? 3 : 1
    );
  const { scenario } = readReplay(
    JSON.parse(JSON.stringify(scenarioReplay(first.scenario, null)))
  );
  const replayed = await replayScenario(SIGN_IN_TARGET, scenario, null);
  expect(executionDigest(replayed)).toBe(executionDigest(first));
  expect(replayed.checks).toEqual(first.checks);
  for (const mutation of mutations(SIGN_IN_TARGET, scenario)) {
    const next = await mutation.execute();
    expect(next.failure).toBeNull();
    if (next.scenario.steps.length <= scenario.steps.length) continue;
    if (
      next.scenario.steps[1]?.action !== 'elapse' ||
      next.scenario.steps[1].args[0] !== 29 * 86_400_000
    )
      continue;
    expect(next.scenario.steps.slice(0, 2)).toEqual([...scenario.steps]);
    expect(next.scenario.input).toEqual(scenario.input);
    expect(next.scenario.seed).toBe(scenario.seed);
    return;
  }
  throw new Error('no mutation continued the recorded feature');
}, 30_000);

const PLANTED: SystemInvariant<SignInWorld> = {
  id: 'test.sign-in-after-recovery',
  contract: 'A deliberately false assertion after signing in.',
  basis: FEATURE,
  domain: 'recovery',
  guarantee: 'recovery',
  severity: 'high',
  scope: 'every sign-in',
  timing: 'settled',
  trust: 'proven',
  needs: ['virtualTime'],
  evidence: 'the recorded action',
  check: ({ timeline }) => {
    if (timeline.some((step) => step.action === 'signIn'))
      throw new BrokenContract('Planted failure', 'signIn');
  },
};

test('one new proven check fails the same feature, generated walk and recorded case', async () => {
  const target = systemTarget({
    ...SIGN_IN,
    invariants: [...SIGN_IN.invariants, PLANTED],
  });
  const authored = await tellStory(target);
  const failure = present(authored.failure, 'the added invariant must break');
  expect(failure).toMatchObject({
    kind: 'invariant',
    invariant: PLANTED.id,
    phase: 'settle',
  });
  const known = regressionCase({
    id: 'planted-sign-in',
    summary: STORY,
    issue: null,
    invariant: PLANTED.id,
    failedAt: 'a'.repeat(40),
    minimumSteps: authored.scenario.steps.length,
    replay: scenarioReplay(authored.scenario, failure.fingerprint),
  });
  expect((await replayRegressionCase(known, [target], null)).status).toBe(
    'returned'
  );
  const plan = planExploration('baseline', {
    target,
    rng: createRng(12),
    corpus: [],
    seen: new Map(),
  });
  const draw = gen(
    exploratoryScenarios(target, { ...plan, maxSteps: 4 }, null)
  );
  const rng = createRng(12);
  for (let run = 0; run < 12; run++) {
    const walk = await draw(rng).execute();
    if (!walk.timeline.some((step) => step.action === 'signIn')) continue;
    expect(walk.failure?.fingerprint).toBe(failure.fingerprint);
    return;
  }
  throw new Error('the generator never signed in');
}, 30_000);

test('the feature passes its Then before recovery detects a broken session refresh', async () => {
  const faulty = systemTarget(
    signInDefinition(SIGN_IN.id, {
      server: (serve) => async (url, init) =>
        url.endsWith('/auth/session') && init?.method === 'GET'
          ? new Response(null, { status: 503 })
          : await serve(url, init),
    })
  );
  const result = await tellStory(faulty);
  expect(result.failure).toMatchObject({
    phase: 'settle',
    kind: 'invariant',
    invariant: 'sign-in.device-shows-what-the-server-grants',
  });
  expect(result.timeline).toHaveLength(2);
  const failure = present(result.failure, 'refresh must fail');
  const known = regressionCase({
    id: 'refresh-after-recovery',
    summary: STORY,
    issue: null,
    invariant: failure.invariant,
    failedAt: 'a'.repeat(40),
    minimumSteps: result.scenario.steps.length,
    replay: scenarioReplay(result.scenario, failure.fingerprint),
  });
  expect((await replayRegressionCase(known, [faulty], null)).status).toBe(
    'returned'
  );
  expect(
    (await replayRegressionCase(known, [SIGN_IN_TARGET], null)).status
  ).toBe('holds');
}, 30_000);

test('direct route probes record the request and expose the response status', async () => {
  await using script = await SIGN_IN_TARGET.open(
    signInSetup('provider list', 1)
  );
  await script.apply(fetchAuth, {
    path: '/auth/providers',
    init: { method: 'GET' },
  });
  expect(await script.read(({ lastStatus }) => lastStatus)).toBe(200);
  const result = await script.finish();
  expect(result.failure).toBeNull();
  const replayed = await replayScenario(SIGN_IN_TARGET, result.scenario, null);
  expect(executionDigest(replayed)).toBe(executionDigest(result));
});

test('step invariants compare the last action with what recovery left behind', async () => {
  const faulty = systemTarget({
    ...SIGN_IN,
    settle: async (probe) => {
      await probe.surface.store.sql.run(sql`DELETE FROM idp_sessions`);
      await SIGN_IN.settle?.(probe);
    },
  });
  const result = await tellStory(faulty);
  expect(result.failure).toMatchObject({
    phase: 'settle',
    kind: 'invariant',
    invariant: 'sign-in.lasts-until-it-is-ended',
  });
}, 30_000);

test('a mistaken Then still fails and carries the replay of the actions it observed', async () => {
  try {
    await pastExpiry();
    throw new Error('the example should have failed at its Then');
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    expect(error.message).toContain('Then Dave is still signed in');
    const line = error.message
      .split('\n')
      .find((text) => text.trim().startsWith('{"schema":"scenario-replay"'));
    const { scenario, fingerprint } = readReplay(
      JSON.parse(present(line, 'feature replay'))
    );
    expect(fingerprint).toBeNull();
    expect(scenario.steps.at(-1)?.args).toEqual([30 * 86_400_000]);
    expect(
      (await replayScenario(SIGN_IN_TARGET, scenario, null)).failure
    ).toBeNull();
  }
}, 30_000);
