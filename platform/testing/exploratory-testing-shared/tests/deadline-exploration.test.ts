import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import {
  executionDigest,
  rankedBranches,
  type ScenarioOutcome,
} from '@platform/deterministic-scenario-shared/outcome';
import {
  atDeadline,
  deadlineChanges,
  replayScenario,
} from '@platform/deterministic-scenario-shared/replay';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { exploreWithinBounds } from '../src/bounded-exploration';
import { exploreDeadlines } from '../src/schedule-exploration';
import { targetOffers } from '../src/strategies';

type Order = {
  session: Session;
  faults: FaultRecorder;
  armed: boolean;
  stop: boolean;
  stopped: boolean;
  retriedAt: number | null;
  copies: number;
};

const retryMs = 37;
type Defect = 'double' | 'wrong-phase' | 'lost-receipt' | null;
function retry(order: Order) {
  order.faults.visit('interruptRetry', [], order.stop, { phase: 'retry' });
  order.stopped = order.stop;
  order.stop = false;
  order.retriedAt = order.session.ports.clock.now();
}

function checkoutSystem(defect: Defect) {
  return defineSystem<Order>({
    name: 'checkout',
    create: (session) => ({
      session,
      faults: createFaultRecorder(),
      armed: false,
      stop: false,
      stopped: false,
      retriedAt: null,
      copies: 0,
    }),
    runtimes: [
      defineRuntime({
        name: 'virtual',
        default: true,
        create: () => virtualTimeRuntime(),
      }),
    ],
    actions: [
      defineAction({
        name: 'loseAnswer',
        act: (order: Order) => {
          order.armed = true;
        },
      }),
      defineAction({
        name: 'interruptRetry',
        act: (order: Order) => {
          order.stop = true;
        },
      }),
      defineAction({
        name: 'buy',
        act: (order: Order) => {
          const { faults, session, armed } = order;
          order.copies = 1;
          order.armed = false;
          faults.visit('loseAnswer', [], armed, {
            phase: armed && defect === 'wrong-phase' ? 'retry' : 'before-ack',
          });
          if (armed)
            session.ports.timers.setTimeout(() => retry(order), retryMs);
        },
      }),
      defineAction({
        name: 'refresh',
        act: (order: Order) => {
          if (
            (defect === 'double' ||
              (defect === 'lost-receipt' && order.stopped)) &&
            order.retriedAt === order.session.ports.clock.now()
          )
            order.copies++;
        },
      }),
    ],
  });
}
function checkout(defect: Defect) {
  return systemTarget<Order>({
    id: 'test/checkout',
    title: 'Checkout',
    domain: 'realtime',
    sources: ['tests'],
    simulation: 'The receipt expires on a virtual timer.',
    mechanisms: ['fault-injection'],
    system: checkoutSystem(defect),
    maxSteps: 12,
    elapse: { minMs: 1, maxMs: 100 },
    watchFaults: (order) => order.faults.watch('loseAnswer', 'interruptRetry'),
    faults: {
      interruptRetry: {
        fault: 'process-restart',
        boundary: 'confirmation worker',
        level: 'ordinary',
        contract: 'The worker can stop during redelivery.',
      },
      loseAnswer: {
        fault: 'delayed-acknowledgement',
        boundary: 'reply',
        level: 'ordinary',
        contract: 'A reply may be lost.',
      },
    },
    invariants: [
      {
        id: 'checkout.once',
        domain: 'realtime',
        contract: 'At most one order is placed.',
        guarantee: 'safety',
        scope: 'one order',
        timing: 'step',
        severity: 'high',
        evidence: 'copies',
        basis: 'fixture',
        needs: [],
        trust: 'provisional',
        check: ({ surface }) => {
          if (surface.copies > 1) throw new Error('duplicate order');
        },
      },
    ],
  });
}
const options = { expired: () => false, maxReplays: 20, limits: null };
function run(target: ScenarioTarget, ...names: string[]) {
  return replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 12,
      network: null,
      input: null,
      decisions: null,
      steps: names.map((action) => ({ action, args: [] })),
    },
    null
  );
}

test('deadline branches straddle the actual retry and replay the failing command', async () => {
  const target = checkout('double');
  const base = await run(target, 'loseAnswer', 'buy', 'refresh');
  expect(base.failure).toBeNull();
  const outcomes: ScenarioOutcome[] = [];
  const search = { ...options, target, base };
  const report = await exploreDeadlines({
    ...search,
    observe: (o) => outcomes.push(o),
  });
  expect(report).toMatchObject({ complete: true, explored: 6, reached: 6 });
  expect(outcomes.slice(0, 3).map((o) => o.timeline[2]?.args[0])).toEqual([
    37, 36, 38,
  ]);
  expect(report.failures).toHaveLength(1);
  const [failed] = report.failures;
  if (!failed) throw new Error('no duplicate detected');
  expect(failed.failure?.invariant).toBe('checkout.once');
  expect(
    executionDigest(await replayScenario(target, failed.scenario, null))
  ).toBe(executionDigest(failed));
  expect(
    (await replayScenario(checkout(null), failed.scenario, null)).failure
  ).toBeNull();
  expect(await exploreDeadlines({ ...search, maxReplays: 2 })).toMatchObject({
    complete: false,
    explored: 2,
  });
  expect(
    await exploreDeadlines({ ...search, expired: () => true })
  ).toMatchObject({ complete: false, explored: 0 });
});

test('a retry deadline exists only after an acknowledgement is lost', async () => {
  const target = checkout('double');
  const base = await run(target, 'buy', 'refresh');
  expect([...deadlineChanges(target, base)]).toEqual([]);
  const search = { ...options, target, base };
  expect((await exploreFaults(search)).failures).toEqual([]);
  const report = await exploreFaults({
    ...search,
    deadlines: true,
    maxReplays: 2,
  });
  expect(report).toMatchObject({
    explored: 2,
    fired: 2,
    confirmedDeadlines: 1,
    complete: false,
  });
  expect(report.failures[0]?.failure?.invariant).toBe('checkout.once');
  expect(report.failures[0]?.features).toContain('deadline:at>refresh');
  expect(report.byPhase).toMatchObject([
    { action: 'loseAnswer', phase: 'before-ack', fired: 2 },
  ]);
});

test('a different phase cannot confirm the targeted effect', async () => {
  const target = checkout('wrong-phase');
  const base = await run(target, 'buy');
  const report = await exploreFaults({
    ...options,
    target,
    base,
    phase: 'before-ack',
  });
  expect(report).toMatchObject({
    fired: 0,
    unconfirmed: 1,
    byPhase: [{ phase: 'before-ack', unconfirmed: 1 }],
  });
  expect(
    (await exploreFaults({ ...options, target, base, phase: 'retry' }))
      .candidates
  ).toBe(0);
});

test('a second fault can interrupt the retry timer created by a lost answer', async () => {
  const target = checkout('lost-receipt');
  const base = await run(target, 'buy', 'refresh');
  const search = { ...options, target, base };
  for (const mode of [{ pairs: true }, { deadlines: true }])
    expect((await exploreFaults({ ...search, ...mode })).failures).toEqual([]);
  const report = await exploreFaults({
    ...search,
    pairs: true,
    deadlines: true,
  });
  const [found] = report.failures;
  expect(found?.failure?.invariant).toBe('checkout.once');
  if (!found) throw new Error('the retry escaped interruption');
  expect(found.scenario.steps).toEqual([
    { action: 'loseAnswer', args: [] },
    { action: 'buy', args: [] },
    { action: 'interruptRetry', args: [] },
    { action: 'elapse', args: [37] },
    { action: 'refresh', args: [] },
  ]);
  expect(report.confirmedTimedPairs).toBeGreaterThan(0);
  expect(report.byFault['interruptRetry']?.fired).toBe(
    report.confirmedTimedPairs
  );
  expect(
    executionDigest(await replayScenario(target, found.scenario, null))
  ).toBe(executionDigest(found));
  expect(
    (await replayScenario(checkout(null), found.scenario, null)).failure
  ).toBeNull();
});

test('a retry without the original deadline cannot earn credit for a timed pair', async () => {
  const original = checkout(null);
  const base = await run(original, 'buy', 'refresh');
  const target: ScenarioTarget = {
    ...original,
    async play(...args) {
      const outcome = await original.play(...args);
      if (!outcome.features.includes('fired:interruptRetry')) return outcome;
      return { ...outcome, deadlines: [] };
    },
  };
  const request = {
    ...options,
    target,
    base,
    phase: 'before-ack',
    second: { phase: 'retry' },
    deadlines: true,
  } as const;
  const report = await exploreFaults(request);
  expect(report.complete).toBe(true);
  expect(report.timedPairs).toBeGreaterThan(0);
  expect(report.confirmedTimedPairs).toBe(0);
  expect(report.unconfirmed).toBe(report.timedPairs);
  expect(report.byFault['interruptRetry']?.fired).toBe(0);
  expect(
    await exploreFaults({ ...request, target: original, maxReplays: 3 })
  ).toMatchObject({
    confirmedTimedPairs: 1,
    explored: 3,
    complete: false,
  });
});

test('systematic campaigns exercise mixed deadline faults and retain phase evidence', async () => {
  const { tally } = await exploreWithinBounds(checkout(null), {
    batches: 6,
    scenariosPerBatch: 8,
    seed: 'retry',
    strategies: ['faults', 'systematic'],
    schedulesPerBase: 20,
  });
  for (const key of [
    'swept:loseAnswer@before-ack',
    'deadline:after-fault',
    'deadline:at>refresh',
  ])
    expect(tally.features.has(key), key).toBe(true);
  expect(tally.schedules + tally.faultSearch.explored).toBeLessThanOrEqual(
    6 * 3 * 20
  );
});

test('overlapping timers share branches and replace existing waits within the horizon', async () => {
  const target = checkout(null);
  const base = await run(target, 'buy', 'refresh');
  const scenario = {
    ...base.scenario,
    steps: [{ action: 'elapse', args: [37] }, ...base.scenario.steps],
  };
  const changes = [
    ...deadlineChanges(target, {
      ...base,
      scenario,
      deadlines: [{ at: 0, delaysMs: [36.5, 37, 38, 100] }],
    }),
  ];
  expect(changes.map(({ ms }) => ms)).toEqual([36, 38, 39, 100, 99]);
  for (const change of changes) {
    expect(atDeadline(scenario, change).steps).toEqual([
      { action: 'elapse', args: [change.ms] },
      ...base.scenario.steps,
    ]);
  }
});

test('deadline waits stay inside the range a target supports', async () => {
  const target = { ...checkout(null), elapse: { minMs: 37, maxMs: 40 } };
  const base = await run(target, 'buy');
  const changes = deadlineChanges(target, {
    ...base,
    deadlines: [{ at: 0, delaysMs: [1, 37, 40] }],
  });
  expect([...changes].map(({ ms }) => ms)).toEqual([37, 38, 40, 39]);
});

test('a full branch queue returns every branch it accepted', () => {
  const branches = rankedBranches<string>(3);
  for (const [rank, name] of ['a', 'b', 'c'].entries())
    branches.add(name, rank);
  expect([branches.next(), branches.next()]).toEqual(['a', 'b']);
  for (const name of ['d', 'e', 'f', 'g']) branches.add(name, 0);
  expect(branches.next()).toBe('d');
  branches.add('h', 1);
  const drained = Array.from({ length: 4 }, () => branches.next());
  expect(drained).toEqual(['e', 'f', 'h', undefined]);
  expect(branches.pending()).toBe(false);
});

test('a previously swept action still gets a probe when it reaches a new phase', async () => {
  const base = await run(checkout(null), 'buy', 'buy');
  const covered = new Map([['swept:loseAnswer', 1]]);
  const limits = { perBase: 2, maxBases: 1 };
  const probes = (names: string[]) =>
    targetOffers([base], new Set(names), covered, limits);
  expect(probes([])).toEqual([]);
  expect(probes(['loseAnswer'])).toEqual([
    { base, only: 'loseAnswer', phase: 'before-ack' },
  ]);
  covered.set('swept:loseAnswer@before-ack', 1);
  expect(probes(['loseAnswer'])).toEqual([]);
});

test('bounded coverage flags an offered phase without a targeted replay', async () => {
  const { problems, tally } = await exploreWithinBounds(checkout(null), {
    batches: 1,
    scenariosPerBatch: 4,
    seed: 'retry',
    strategies: ['faults'],
    schedulesPerBase: 0,
  });
  expect(tally.features.has('site:loseAnswer@before-ack')).toBe(true);
  expect(problems).toContain(
    'test/checkout: no confirmed sweep for loseAnswer@before-ack'
  );
});
