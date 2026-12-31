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
      const { findings, tallies, corpus } = await campaign([target], {
        seed,
        maxBatches: 4,
        maxRuns: 3,
        schedulesPerBase: 4,
      });
      expect(findings.map(({ failure }) => failure.invariant)).toContain(
        'tally.adds-up'
      );
      expect(corpus.length).toBeGreaterThan(0);
      return JSON.stringify([
        findings.map(({ minimized }) => minimized.scenario),
        [...tallies.values()].map(({ applied, idle }) => [applied, idle]),
        corpus.map(({ id }) => id),
      ]);
    };
    const first = await summary('one');
    expect(await summary('one')).toBe(first);
    expect(await summary('two')).not.toBe(first);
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

test.each(EXPLORATION_STRATEGIES)(
  'replays around a %s batch do not shrink the next one',
  async (strategy) => {
    const clock = { ms: 0 };
    const subject = tallyTarget(null);
    const target: ScenarioTarget = {
      ...subject,
      play: (...args) => {
        clock.ms += 25;
        return subject.play(...args);
      },
    };
    const runs: number[] = [];
    const { tallies } = await campaign([target], {
      strategies: [...new Set([strategy, 'systematic', 'faults'] as const)],
      batchMs: 1_000,
      maxRuns: 100,
      maxBatches: 4,
      schedulesPerBase: 20,
      budget: { ...BUDGET, now: () => clock.ms },
      observe: (event) => {
        if (event.type === 'started') runs.push(event.batch.runs);
      },
    });
    expect(runs).toEqual([8, 40, 40, 40]);
    const tally = tallies.get(target.id);
    expect(tally?.searchMs).toBeGreaterThan(0);
    expect(tally?.elapsedMs).toBe(
      25 * ((tally?.scenarios ?? 0) + (tally?.shrinkScenarios ?? 0))
    );
  }
);

describe('what an exploratory campaign remembers', () => {
  test('a successful reordering seeds later mutations', async () => {
    const target = auctionTarget(null);
    const { corpus, tallies } = await campaign([target], {
      strategies: ['systematic'],
      maxBatches: 1,
      auditShare: 0,
    });
    const saved = corpus.find(
      ({ scenario }) => scenario.decisions?.schedule?.picks.length
    );
    expect(saved).toBeDefined();
    if (!saved) return;
    const replay = await replayScenario(target, saved.scenario, null);
    expect(replay.failure).toBeNull();
    expect(replay.features.toSorted()).toEqual([...saved.features]);
    expect(tallies.get(target.id)?.sweptSteps).toBe(0);
  });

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
  expect(tally.faultSearch.explored).toBe(0);
  const { tally: mixed } = await exploreWithinBounds(target, {
    ...bounds,
    strategies: ['faults', 'systematic'],
    schedulesPerBase: 4,
  });
  expect(mixed.faultSearch.explored).toBeGreaterThan(0);
  expect(mixed.faultSearch.explored + mixed.schedules).toBeLessThanOrEqual(
    6 * 3 * 4
  );
  expect(mixed.faultSearch.fired).toBeGreaterThan(0);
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

test('campaigns count only confirmed fault pairs and post-fault races within their budget', async () => {
  const target = tallyTarget(null);
  const { tally } = await exploreWithinBounds(target, {
    seed: 'mixed-order',
    batches: 6,
    scenariosPerBatch: 5,
    schedulesPerBase: 24,
    strategies: ['systematic', 'faults', 'races'],
  });
  const races = tally.features.get('race:after-fault') ?? 0;
  const pairs = tally.features.get('sweep:fault-pair') ?? 0;
  expect(races).toBeGreaterThan(0);
  expect(pairs).toBeGreaterThan(0);
  expect(races + pairs).toBeLessThan(tally.faultSearch.fired);
  expect(tally.faultSearch.explored + tally.schedules).toBeLessThanOrEqual(
    6 * 3 * 24
  );
});

test('two consistent replays must also agree with the recorded choices and sends', async () => {
  const target = auctionTarget(null);
  const base = await replayScenario(target, BID_WHILE_CLOSING, null);
  const { schedule, sent } = base.decisions;
  expect(schedule[0]?.size).toBeGreaterThan(1);
  expect(sent.length).toBeGreaterThan(0);
  const drift = [
    [
      'scheduler choice 0',
      {
        ...base.decisions,
        schedule: schedule.map((pick, at) =>
          at === 0 ? { ...pick, index: 1 } : pick
        ),
      },
    ],
    [
      'network send 0',
      {
        ...base.decisions,
        sent: sent.map((send, at) =>
          at === 0 ? { ...send, decision: { deliveries: [] } } : send
        ),
      },
    ],
  ] as const;
  for (const [where, decisions] of drift) {
    const finding = await auditDeterminism({
      target,
      outcome: { ...base, decisions },
      discovery: {
        strategy: 'systematic',
        seed: 1,
        replayPath: null,
        shrinks: 0,
      },
      budget: BUDGET,
    });
    expect(finding?.failure.kind).toBe('nondeterminism');
    expect(finding?.confirmation).toMatchObject({
      reproduced: 2,
      identical: false,
      divergence: where,
    });
  }
});
