import { describe, expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { exploreWithinBounds } from '@platform/exploratory-testing-shared/bounded-exploration';
import type { ExploratoryCampaignRequest } from '@platform/exploratory-testing-shared/exploratory-campaign';
import { runExploratoryCampaign } from '@platform/exploratory-testing-shared/exploratory-campaign';
import { auditDeterminism } from '@platform/exploratory-testing-shared/investigate';
import { EXPLORATION_STRATEGIES } from '@platform/exploratory-testing-shared/strategies';
import { auctionTarget, BID_WHILE_CLOSING } from './auction-fixture';
import { tallyTarget } from './shared-tally-target';

const BUDGET = {
  now: () => 0,
  limits: null,
  minimizeMs: Number.POSITIVE_INFINITY,
  maxReplays: 100,
  confirmations: 2,
} as const;

function campaign(
  targets: readonly ScenarioTarget[],
  changes: Partial<ExploratoryCampaignRequest> = {}
) {
  return runExploratoryCampaign({
    targets,
    emphasis: new Map(),
    strategies: EXPLORATION_STRATEGIES,
    seed: 'campaign',
    deadlineMs: Number.POSITIVE_INFINITY,
    batchMs: Number.POSITIVE_INFINITY,
    maxRuns: 20,
    maxBatches: 8,
    maxShrinks: 50,
    auditShare: 0.2,
    schedulesPerBase: 60,
    corpus: [],
    coverage: new Map(),
    known: new Set(),
    budget: BUDGET,
    observe: () => undefined,
    ...changes,
  });
}

describe('an exploratory campaign', () => {
  test('is the same campaign when it is run again with its seed', async () => {
    const target = tallyTarget('wrong-sum');
    const summary = async (seed: string) => {
      const { findings, tallies, corpus } = await campaign([target], { seed });
      return JSON.stringify([
        findings.map(({ minimized }) => minimized.scenario),
        [...tallies.values()].map(({ applied, idle }) => [applied, idle]),
        corpus.map(({ id }) => id),
      ]);
    };
    expect(await summary('one')).toBe(await summary('one'));
    expect(await summary('one')).not.toBe(await summary('two'));
  });

  test('stops at its deadline', async () => {
    const clock = { reads: 0 };
    const deadlineMs = 40;
    const { batches } = await campaign([tallyTarget(null)], {
      deadlineMs,
      batchMs: 10,
      maxBatches: 1_000,
      budget: { ...BUDGET, now: () => clock.reads++ },
    });
    expect(batches).toBeGreaterThan(0);
    expect(clock.reads).toBeLessThan(2 * deadlineMs);
  });

  test('stops where it is when it is asked to', async () => {
    const clock = { reads: 0, started: 0 };
    const state = await campaign([tallyTarget(null)], {
      maxBatches: 1_000,
      budget: {
        ...BUDGET,
        now: () => clock.reads++,
        stopRequested: () => clock.started > 2,
      },
      observe: ({ type }) => {
        if (type === 'started') clock.started += 1;
      },
    });
    expect(state.batches).toBe(3);
    const [tally] = [...state.tallies.values()];
    expect(tally?.scenarios).toBe(2 * 20);
    expect(tally?.elapsedMs).toBeLessThanOrEqual(clock.reads);
  });
});

describe('what an exploratory campaign remembers', () => {
  test('a known failure is a recurrence, not a new finding', async () => {
    const target = tallyTarget('wrong-sum');
    const first = await campaign([target]);
    const known = new Set(
      first.findings.map(({ failure }) => failure.fingerprint)
    );
    expect(known.size).toBeGreaterThan(0);
    const second = await campaign([target], { known });
    const repeated = second.findings.filter(({ failure }) =>
      known.has(failure.fingerprint)
    );
    expect(repeated).toEqual([]);
    expect(
      Object.keys(second.recurrences).some((fingerprint) =>
        known.has(fingerprint)
      )
    ).toBe(true);
  });

  test('every target gets a turn and builds on a stored corpus', async () => {
    const targets = [tallyTarget(null), auctionTarget(null)];
    const { corpus, tallies } = await campaign(targets);
    expect([...tallies.keys()]).toEqual(targets.map(({ id }) => id));
    expect(corpus.length).toBeGreaterThan(0);
    const next = await campaign(targets, {
      corpus,
      strategies: ['mutation'],
      maxBatches: 2,
    });
    for (const { strategies } of next.tallies.values())
      expect(Object.keys(strategies)).toEqual(['mutation']);
  });
});

describe('an exploratory campaign with stored coverage', () => {
  test('only what no earlier campaign has seen is kept', async () => {
    const targets = [tallyTarget(null)];
    const first = await campaign(targets);
    const seen = new Map(
      [...first.tallies].map(([id, { features }]) => [id, features])
    );
    const next = await campaign(targets, { coverage: seen });
    expect(next.corpus.length).toBeLessThan(first.corpus.length);
    for (const { scenario, features } of next.corpus)
      expect(
        features.some((name) => !seen.get(scenario.target)?.has(name))
      ).toBe(true);
  });

  test('a target with nothing new left is still audited and searched', async () => {
    const targets = [tallyTarget(null)];
    const request = {
      auditShare: 1,
      maxBatches: 3,
      strategies: ['systematic'],
    } as const;
    const first = await campaign(targets, request);
    const seen = new Map(
      [...first.tallies].map(([id, { features }]) => [id, features])
    );
    const again = await campaign(targets, { ...request, coverage: seen });
    expect(again.corpus).toEqual([]);
    for (const { determinismAudits, schedules } of again.tallies.values()) {
      expect(determinismAudits).toBe(3);
      expect(schedules).toBeGreaterThan(0);
    }
  });
});

test('an expensive target can be explored within tighter bounds', async () => {
  const target = tallyTarget(null);
  const bounds = { seed: 'cheap', batches: 6, scenariosPerBatch: 5 } as const;
  const { tally } = await exploreWithinBounds(target, {
    ...bounds,
    strategies: ['baseline', 'systematic'],
    auditShare: 0,
    schedulesPerBase: 2,
  });
  expect(Object.keys(tally.strategies).sort()).toEqual([
    'baseline',
    'systematic',
  ]);
  expect(tally.determinismAudits).toBe(0);
  const { tally: usual } = await exploreWithinBounds(target, bounds);
  expect(tally.schedules).toBeLessThanOrEqual(6 * 3 * 2);
  expect(usual.determinismAudits).toBeGreaterThan(0);
});

test('a run that depends on another run is a test infrastructure defect', async () => {
  const audit = async (target: ScenarioTarget) =>
    auditDeterminism({
      target,
      outcome: await replayScenario(target, BID_WHILE_CLOSING, null),
      discovery: {
        strategy: 'broad',
        seed: 1,
        replayPath: null,
        shrinks: 0,
      },
      budget: BUDGET,
    });
  expect(await audit(auctionTarget(null))).toBeNull();
  const finding = await audit(auctionTarget('remembers-other-runs'));
  expect(finding?.classification.finding).toBe('infrastructure-bug');
  expect(finding?.confirmation.identical).toBe(false);
});
