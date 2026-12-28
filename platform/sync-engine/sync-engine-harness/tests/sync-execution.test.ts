import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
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
import { regressionCase } from '@platform/regression-testing-harness/regression-case';
import { replayRegressionCase } from '@platform/regression-testing-harness/regression-replay';
import sql from '@platform/sql-shared/sql';
import type { SyncWorld } from '@platform/sync-engine-harness/sync-writes';
import {
  SYNC,
  SYNC_TARGET,
  syncSetup,
} from '@platform/sync-engine-harness/system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { createRng } from '@platform/test-runtime-shared/rng';
import './steps/index';
import { syncLifecycle, useSyncWorld } from './steps/world';

const FEATURE = 'platform/sync-engine/specs/note-writing.feature';
const STORY = "A new note shows at once on its writer's device";
const GARBLED = 'A garbled live update never shows a note without its text';

function examples(source: string, featureUri = FEATURE) {
  const cases = new Map<string, () => Promise<void>>();
  runFeature(
    source,
    {
      packageName: '@platform/sync-engine-harness',
      featureUri,
      tags: '',
    },
    (name, run) => cases.set(name, run)
  );
  return (name: string) => present(cases.get(name), name)();
}

const readFeature = (path: string) =>
  Bun.file(new URL(`../../../../${path}`, import.meta.url)).text();
const source = await readFeature(FEATURE);
const story = examples(source);
const OFFLINE = 'platform/sync-engine/specs/notes-offline.feature';
const MEMBERSHIP = 'platform/sync-engine/specs/shared-space-membership.feature';
const offline = examples(await readFeature(OFFLINE), OFFLINE);
const membership = examples(await readFeature(MEMBERSHIP), MEMBERSHIP);

const badAssertion = examples(
  source.replace(
    'Then Alice sees the note "Groceries" at once',
    'Then Alice sees the note "Missing" at once'
  )
);

async function tellStory(
  target: typeof SYNC_TARGET,
  name: string,
  run = story
): Promise<ScenarioOutcome> {
  const lifecycle = syncLifecycle(target);
  const outcomes: ScenarioOutcome[] = [];
  setWorld({
    ...lifecycle,
    async dispose(world) {
      await lifecycle.dispose(world);
      outcomes.push(await world.s.finish());
    },
  });
  try {
    await run(name);
    return present(outcomes[0], 'completed sync example');
  } catch (error) {
    if (error instanceof ScenarioError) return error.outcome;
    throw error;
  } finally {
    useSyncWorld();
  }
}

test('the recorded feature replays network faults, elapsed time and all applicable checks', async () => {
  const first = await tellStory(SYNC_TARGET, GARBLED);
  expect(first.failure).toBeNull();
  const { scenario } = readReplay(
    JSON.parse(JSON.stringify(scenarioReplay(first.scenario, null)))
  );
  expect(scenario.target).toBe('services/sync');
  expect(scenario.steps.every(SYNC_TARGET.accepts)).toBe(true);
  expect(scenario.steps.map(({ action }) => action)).toEqual(
    expect.arrayContaining([
      'addClient',
      'setFaults',
      'brokerCrash',
      'brokerRestart',
      'armPubsubFault',
      'domain',
      'elapse',
    ])
  );
  expect(
    scenario.steps.find(({ action }) => action === 'domain')?.args
  ).toEqual([
    {
      clientId: 'alice',
      mutation: 'setNote',
      args: { id: 'Groceries', title: 'Groceries', body: 'milk' },
    },
  ]);
  expect(
    scenario.steps.some(
      ({ action, args }) => action === 'elapse' && args[0] === 500
    )
  ).toBe(true);
  expect(first.commands.skipped).toBe(0);
  for (const invariant of SYNC.invariants) {
    expect(first.checks[invariant.id]).toBeGreaterThanOrEqual(
      invariant.timing === 'step' ? first.timeline.length : 1
    );
  }
  const replayed = await replayScenario(SYNC_TARGET, scenario, null);
  expect(executionDigest(replayed)).toBe(executionDigest(first));
  expect(replayed.checks).toEqual(first.checks);
}, 30000);

test('a membership change schedules the same requests before and after replay', async () => {
  const first = await tellStory(
    SYNC_TARGET,
    'New notes stop reaching someone who left the shared space',
    membership
  );
  expect(first.failure).toBeNull();
  const replayed = await replayScenario(SYNC_TARGET, first.scenario, null);
  expect(executionDigest(replayed)).toBe(executionDigest(first));
}, 30000);

test('losses recorded for other messages never fall on the recovery', async () => {
  const undisturbed = await replayScenario(
    SYNC_TARGET,
    {
      ...syncSetup(),
      target: SYNC_TARGET.id,
      input: { clientCount: 2, atAppPace: false },
      steps: [{ action: 'elapse', args: [10] }],
    },
    null
  );
  const work = present(undisturbed.timeline[0], 'the wait').messages;
  const picks = undisturbed.decisions.sent
    .slice(work.to)
    .map(({ link, nth }) => ({ link, nth, deliveries: [] }));
  expect(picks.length).toBeGreaterThan(20);
  const { scenario } = undisturbed;
  const shifted = await replayScenario(
    SYNC_TARGET,
    {
      ...scenario,
      decisions: {
        ...scenario.decisions,
        network: { rest: 'reliable', picks },
      },
    },
    null
  );
  expect(shifted.failure).toBeNull();
  expect(executionDigest(shifted)).toBe(executionDigest(undisturbed));
}, 30000);

test('authored devices replay without entering the generator and invalid recordings are refused', () => {
  expect(SYNC_TARGET.actions.map(({ name }) => name)).not.toContain(
    'addClient'
  );
  expect(
    SYNC_TARGET.accepts({
      action: 'addClient',
      args: [{ id: 'alice', actorId: 'alice' }],
    })
  ).toBe(true);
  expect(
    SYNC_TARGET.accepts({ action: 'addClient', args: [{ id: 'alice' }] })
  ).toBe(false);
  expect(
    SYNC_TARGET.accepts({
      action: 'domain',
      args: [{ clientId: 'alice', mutation: 'absent', args: {} }],
    })
  ).toBe(false);
  expect(
    SYNC_TARGET.accepts({
      action: 'setFaults',
      args: ['alice', 'sync', 'absent'],
    })
  ).toBe(false);
  expect(SYNC_TARGET.accepts({ action: 'armHttpFault', args: ['alice'] })).toBe(
    false
  );
});

const PLANTED: SystemInvariant<SyncWorld> = {
  id: 'test.sync-saves',
  basis: FEATURE,
  timing: 'settled',
  trust: 'proven',
  domain: 'persistence',
  guarantee: 'transaction',
  severity: 'high',
  scope: 'a device that attempted a mutation',
  contract: 'Deliberately fail after a domain operation.',
  needs: ['virtualTime'],
  evidence: 'the domain operation',
  check: ({ timeline }) => {
    if (timeline.some(({ action }) => action === 'domain'))
      throw new BrokenContract('Planted failure', 'domain');
  },
};

async function generatedSave(target: typeof SYNC_TARGET, base?: Scenario) {
  const rng = createRng(12);
  const plan = planExploration(base === undefined ? 'baseline' : 'mutation', {
    target,
    rng,
    seen: new Map(),
    corpus: base === undefined ? [] : [base],
  });
  const weights = Object.fromEntries(
    target.actions.map(({ name }) => [name, Number(name === 'domain')])
  );
  const draw = gen(
    exploratoryScenarios(target, { ...plan, weights, maxSteps: 3 }, null)
  );
  for (let attempt = 0; attempt < 24; attempt++) {
    const result = await draw(rng).execute();
    if (
      base !== undefined &&
      JSON.stringify(result.scenario.steps.slice(0, base.steps.length)) !==
        JSON.stringify(base.steps)
    )
      continue;
    if (
      result.timeline
        .slice(base?.steps.length ?? 0)
        .some(({ action }) => action === 'domain')
    )
      return result;
  }
  throw new Error('exploration did not exercise a sync mutation');
}

test('one new invariant reaches authored, generated and continued scenarios and regression replay', async () => {
  const target = systemTarget({
    ...SYNC,
    invariants: [...SYNC.invariants, PLANTED],
  });
  const first = await tellStory(target, STORY);
  const failure = present(first.failure, 'the planted invariant must break');
  expect(failure).toMatchObject({
    kind: 'invariant',
    invariant: PLANTED.id,
    phase: 'settle',
  });
  expect((await generatedSave(target)).failure?.fingerprint).toBe(
    failure.fingerprint
  );
  const continued = await generatedSave(target, first.scenario);
  expect(continued.failure?.fingerprint).toBe(failure.fingerprint);
  expect(continued.scenario.input).toEqual(first.scenario.input);
  const regression = regressionCase({
    id: 'planted-sync-write',
    summary: STORY,
    issue: null,
    invariant: PLANTED.id,
    failedAt: 'a'.repeat(40),
    minimumSteps: first.scenario.steps.length,
    replay: scenarioReplay(first.scenario, failure.fingerprint),
  });
  expect((await replayRegressionCase(regression, [target], null)).status).toBe(
    'returned'
  );
  expect(
    (await replayRegressionCase(regression, [SYNC_TARGET], null)).status
  ).toBe('holds');
}, 30000);

test('a write seen in the feature cannot be lost between its Then and recovery', async () => {
  const faulty = systemTarget({
    ...SYNC,
    settle: async (probe) => {
      const client = present(probe.surface.clients.get('alice'), 'writer');
      await client.db.run(
        sql`UPDATE sync_engine_mutations SET deleted_at = '2000-01-01' WHERE deleted_at IS NULL`
      );
      await SYNC.settle?.(probe);
    },
  });
  const outcome = await tellStory(
    faulty,
    'A note written offline shows for its writer but waits to reach others',
    offline
  );
  expect(outcome.failure).toMatchObject({
    phase: 'settle',
    kind: 'invariant',
    invariant: 'sync.saved-write-is-never-lost',
  });
  const replayed = await replayScenario(faulty, outcome.scenario, null);
  expect(replayed.failure?.fingerprint).toBe(outcome.failure?.fingerprint);
}, 30000);

test('a mistaken Then reports a replayable prefix without manufacturing an invariant failure', async () => {
  try {
    await badAssertion(STORY);
    throw new Error('the mistaken assertion passed');
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    expect(error.message).toContain(
      'Then Alice sees the note "Missing" at once'
    );
    const line = error.message
      .split('\n')
      .find((text) => text.trim().startsWith('{"schema":"scenario-replay"'));
    const { scenario, fingerprint } = readReplay(
      JSON.parse(present(line, 'sync replay'))
    );
    expect(fingerprint).toBeNull();
    expect(scenario.steps.map(({ action }) => action)).toEqual([
      'addClient',
      'domain',
    ]);
    expect(
      (await replayScenario(SYNC_TARGET, scenario, null)).failure
    ).toBeNull();
  }
});
