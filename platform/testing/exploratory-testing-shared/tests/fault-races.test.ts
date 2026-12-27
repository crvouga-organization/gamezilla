import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { deliveryChanges } from '@platform/deterministic-scenario-shared/network-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { RELIABLE_NETWORK } from '@platform/test-runtime-shared/network-state';
import { investigate } from '../src/investigate';
import { exploreSchedules } from '../src/schedule-exploration';
import { auctionTarget, BID_WHILE_CLOSING } from './auction-fixture';

const options = { maxReplays: 100, limits: null, expired: () => false };
const duplicate = { ...RELIABLE_NETWORK, duplicateProbability: 1 };

const investigation = {
  discovery: {
    strategy: 'systematic',
    seed: 1,
    shrinks: 0,
    replayPath: null,
  },
  budget: {
    now: () => 0,
    limits: null,
    minimizeMs: 1000,
    maxReplays: 200,
    confirmations: 3,
  },
} as const;

test('a retry accepted after closing needs a duplicate and a different task order', async () => {
  const target = {
    ...auctionTarget('takes-late-retries'),
    networks: { ordinary: [duplicate] },
  };
  const base = await replayScenario(target, BID_WHILE_CLOSING, null);
  expect(base.failure).toBeNull();
  const faults = await exploreFaults({ ...options, target, base });
  const orders = await exploreSchedules({
    ...options,
    target,
    scenario: base.scenario,
    maxSchedules: 100,
    deviations: 2,
  });
  expect(orders.complete && faults.complete).toBe(true);
  expect(orders.failures).toEqual([]);
  expect(faults.failures).toEqual([]);
  const mixed = await exploreFaults({ ...options, target, base, races: true });
  expect(mixed.failures.map((o) => o.failure?.invariant)).toEqual([
    'auction.closes',
  ]);
  expect(mixed.complete).toBe(true);
  expect(mixed.raced).toBeGreaterThan(0);
  expect(mixed.fired).toBe(mixed.explored);
  const [found] = mixed.failures;
  if (!found?.failure) throw new Error('no failure replay');
  const picks = found.scenario.decisions;
  expect(picks?.network?.picks.some((p) => p.deliveries.length === 2)).toBe(
    true
  );
  expect(picks?.schedule?.picks.some((p) => p.index > 0)).toBe(true);
  const finding = await investigate({
    target,
    original: found,
    smallest: found,
    ...investigation,
  });
  expect(finding.confirmation).toMatchObject({
    identical: true,
    reproduced: 3,
  });
  expect(finding.failure.fingerprint).toBe(found.failure.fingerprint);
  const reduced = finding.minimized.scenario;
  expect(reduced.decisions?.network?.picks).toHaveLength(1);
  expect(reduced.decisions?.schedule?.picks).toHaveLength(1);
  expect(
    (await replayScenario(auctionTarget(null), reduced, null)).failure
  ).toBeNull();
});

test('a delay already paid on every send is not an injectable change', async () => {
  const network = { ...RELIABLE_NETWORK, latencyMeanMs: 8 };
  const target = { ...auctionTarget(null), networks: { ordinary: [network] } };
  const base = await replayScenario(
    target,
    { ...BID_WHILE_CLOSING, network },
    null
  );
  expect(base.failure).toBeNull();
  expect(base.decisions.sent.length).toBeGreaterThan(0);
  expect(deliveryChanges(target, base)).toEqual([]);
});

test('a cut link can recover on the next send only through a heal decision', async () => {
  const profile = {
    ...duplicate,
    duplicateProbability: 0.5,
    partitionProbability: 0.2,
    healProbability: 0.5,
  };
  const target = { ...auctionTarget(null), networks: { ordinary: [profile] } };
  const step = { action: 'bid', args: ['ann', 5] };
  const base = await replayScenario(
    target,
    {
      ...BID_WHILE_CLOSING,
      steps: [step, step],
      decisions: {
        network: {
          rest: 'reliable',
          picks: [
            { link: 'ann>house', nth: 0, deliveries: [], partition: 'cut' },
          ],
        },
      },
    },
    null
  );
  const later = deliveryChanges(target, base).filter((c) => c.pick.nth === 1);
  expect(later.length).toBeGreaterThan(0);
  expect(later.every((c) => c.pick.partition === 'healed')).toBe(true);
  expect(later.some((c) => c.pick.deliveries.length === 1)).toBe(true);
  const sweeps = await exploreFaults({ ...options, target, base });
  expect(sweeps.fired).toBe(sweeps.candidates);
});

test.each([
  [
    'partition',
    { partitionProbability: 1 },
    { deliveries: [], partition: 'cut' },
  ],
  ['loss', { dropProbability: 1 }, { deliveries: [] }],
  ['duplication', { duplicateProbability: 1 }, { deliveries: [3, 3] }],
] as const)(
  'certain %s rules out incompatible network choices',
  async (_name, override, only) => {
    const profile = { ...duplicate, latencyMeanMs: 3, ...override };
    const target = {
      ...auctionTarget(null),
      networks: { ordinary: [profile] },
    };
    const base = await replayScenario(target, BID_WHILE_CLOSING, null);
    const changes = deliveryChanges(target, base);
    expect(changes.length).toBe(3);
    for (const { pick } of changes) expect(pick).toMatchObject(only);
  }
);

test('small budgets spread races across faults and share attempts with pairs deterministically', async () => {
  const target = {
    ...auctionTarget(null),
    networks: { ordinary: [duplicate] },
  };
  const base = await replayScenario(target, BID_WHILE_CLOSING, null);
  async function run(pairs: boolean) {
    const raced: string[] = [];
    const report = await exploreFaults({
      ...options,
      target,
      base,
      pairs,
      races: true,
      maxReplays: 6,
      observe: ({ scenario: { decisions } }) => {
        if (decisions?.schedule?.picks.length)
          raced.push(decisions?.network?.picks[0]?.link ?? '');
      },
    });
    expect(report).toMatchObject({ complete: false, explored: 6, fired: 6 });
    expect(report.raced).toBe(raced.length);
    if (pairs) expect(report.paired).toBeGreaterThan(0);
    return raced;
  }
  expect(new Set((await run(false)).slice(0, 2)).size).toBe(2);
  const mixed = await run(true);
  expect(mixed.length).toBeGreaterThan(0);
  expect(await run(true)).toEqual(mixed);
});

test('a delayed duplicate can arrive after closing even in the original task order', async () => {
  const profile = { ...duplicate, reorderWindowMs: 5 };
  const target = {
    ...auctionTarget('takes-late-retries'),
    networks: { ordinary: [profile] },
  };
  const scenario = {
    ...BID_WHILE_CLOSING,
    steps: [...BID_WHILE_CLOSING.steps, { action: 'elapse', args: [5] }],
  };
  const base = await replayScenario(target, scenario, null);
  expect(base.failure).toBeNull();
  const report = await exploreFaults({ ...options, target, base });
  expect(report.complete).toBe(true);
  expect(report.failures).toHaveLength(1);
  const [found] = report.failures;
  expect(found?.failure?.invariant).toBe('auction.closes');
  expect(found?.scenario.decisions?.schedule?.picks).toEqual([]);
  expect(found?.scenario.decisions?.network?.picks[0]?.deliveries).toEqual([
    0, 5,
  ]);
});

test('a race that loses the original injection is unconfirmed even if its task ran', async () => {
  const original = auctionTarget('takes-late-retries');
  const target = {
    ...original,
    networks: { ordinary: [duplicate] },
    play: async (...args: Parameters<typeof original.play>) => {
      const result = await original.play(...args);
      if (!result.scenario.decisions?.schedule?.picks.length) return result;
      return { ...result, decisions: { ...result.decisions, sent: [] } };
    },
  };
  const base = await replayScenario(target, BID_WHILE_CLOSING, null);
  const report = await exploreFaults({ ...options, target, base, races: true });
  expect(report.raced).toBeGreaterThan(0);
  expect(report.confirmedRaces).toBe(0);
  expect(report.unconfirmed).toBe(report.raced);
  expect(report.fired).toBe(3);
  expect(report.failures.map((o) => o.failure?.invariant)).toEqual([
    'auction.closes',
  ]);
});

test('a send shifted into settlement cannot confirm a delivery race', async () => {
  const original = auctionTarget(null);
  const target = {
    ...original,
    networks: { ordinary: [duplicate] },
    play: async (...args: Parameters<typeof original.play>) => {
      const result = await original.play(...args);
      if (!result.scenario.decisions?.schedule?.picks.length) return result;
      const timeline = result.timeline.map((entry) => ({
        ...entry,
        messages: { from: 0, to: 0 },
      }));
      return { ...result, timeline };
    },
  };
  const base = await replayScenario(target, BID_WHILE_CLOSING, null);
  const report = await exploreFaults({ ...options, target, base, races: true });
  expect(report.raced).toBeGreaterThan(0);
  expect(report.confirmedRaces).toBe(0);
  expect(report.unconfirmed).toBe(report.raced);
  expect(report.fired).toBe(3);
});

test('one single, one pair and one race fit a three-replay budget when both are available', async () => {
  const target = {
    ...auctionTarget(null),
    networks: { ordinary: [duplicate] },
  };
  const base = await replayScenario(
    target,
    { ...BID_WHILE_CLOSING, seed: 2 },
    null
  );
  const request = {
    ...options,
    target,
    base,
    pairs: true,
    races: true,
    maxReplays: 3,
  };
  expect(await exploreFaults(request)).toMatchObject({
    complete: false,
    explored: 3,
    fired: 3,
    confirmedPairs: 1,
    confirmedRaces: 1,
  });
  let attempts = 0;
  const limited = await exploreFaults({
    ...request,
    expired: () => attempts >= 1,
    observe: () => {
      attempts++;
    },
  });
  expect(limited).toMatchObject({
    complete: false,
    explored: 1,
    fired: 1,
    paired: 0,
    raced: 0,
  });
});

test('two different bids of the same amount cannot stand in for a retry', async () => {
  const target = auctionTarget('takes-late-retries');
  const base = await replayScenario(
    target,
    {
      ...BID_WHILE_CLOSING,
      steps: [
        { action: 'bid', args: ['ann', 5] },
        { action: 'close', args: [] },
        { action: 'bid', args: ['ann', 5] },
      ],
    },
    null
  );
  expect(base.failure).toBeNull();
});
