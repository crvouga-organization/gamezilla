import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import {
  commutes,
  exploreSchedules,
} from '@platform/exploratory-testing-shared/schedule-exploration';
import type { AuctionDefect } from './auction-fixture';
import { auctionTarget, BID_WHILE_CLOSING } from './auction-fixture';

function explore(defect: AuctionDefect | null, maxSchedules: number) {
  return exploreSchedules({
    target: auctionTarget(defect),
    scenario: BID_WHILE_CLOSING,
    deviations: 2,
    maxSchedules,
    expired: () => false,
    limits: null,
  });
}

test('an order nobody asked for is found by trying every other order', async () => {
  const target = auctionTarget('takes-late-bids');
  const usual = await replayScenario(target, BID_WHILE_CLOSING, null);
  expect(usual.failure).toBeNull();
  const { failures, complete } = await explore('takes-late-bids', 200);
  expect(complete).toBe(true);
  expect(failures.map(({ failure }) => failure?.invariant)).toEqual([
    'auction.closes',
  ]);
  const [found] = failures;
  if (found === undefined) return;
  const again = await replayScenario(target, found.scenario, null);
  expect(again.failure?.fingerprint).toBe(found.failure?.fingerprint ?? '');
});

test('a sound system survives every order, and the search says it was complete', async () => {
  const { failures, complete, explored } = await explore(null, 200);
  expect([failures.length, complete]).toEqual([0, true]);
  expect(explored).toBeGreaterThan(3);
});

test('a search that ran out of budget does not claim to be complete', async () => {
  expect(await explore(null, 2)).toMatchObject({
    explored: 2,
    complete: false,
  });
});

test('only tasks of different, named owners can be swapped without effect', () => {
  const choice = (...scopes: readonly string[]) => ({
    at: 0,
    index: 0,
    size: scopes.length,
    scopes,
  });
  expect(commutes(choice('ann', 'bob'), 1)).toBe(true);
  expect(commutes(choice('ann', 'ann'), 1)).toBe(false);
  expect(commutes(choice('', 'bob'), 1)).toBe(false);
  expect(commutes(choice('ann', ''), 1)).toBe(false);
});

const round = {
  action: 'together',
  args: [
    [
      { action: 'bid', args: ['ann', 4] },
      { action: 'bid', args: ['bob', 4] },
    ],
  ],
};
const closing = {
  action: 'together',
  args: [
    [
      { action: 'bid', args: ['ann', 5] },
      { action: 'close', args: [] },
    ],
  ],
};

function longAuction(defect: AuctionDefect | null, deviations: 1 | 2) {
  const scenario = {
    ...BID_WHILE_CLOSING,
    steps: [...Array.from({ length: 48 }, () => round), closing],
  };
  return exploreSchedules({
    target: auctionTarget(defect),
    scenario,
    deviations,
    maxSchedules: 10,
    expired: () => false,
    limits: null,
  });
}

test('a late bid is reachable even when early races outnumber the replay budget', async () => {
  const report = await longAuction('takes-late-bids', 1);
  expect(report).toMatchObject({ explored: 10, complete: false });
  expect(report.failures[0]?.failure?.invariant).toBe('auction.closes');
  expect((await longAuction(null, 1)).failures).toEqual([]);
});

test('two races can combine before the search has exhausted single changes', async () => {
  const defect = 'takes-late-bids-after-a-gap';
  expect((await longAuction(defect, 1)).failures).toEqual([]);
  const report = await longAuction(defect, 2);
  expect(report).toMatchObject({ explored: 10, complete: false });
  const [found] = report.failures;
  expect(found?.failure?.invariant).toBe('auction.closes');
  if (!found?.failure) return;
  expect(found.scenario.decisions?.schedule?.picks).toHaveLength(2);
  const replay = await replayScenario(
    auctionTarget(defect),
    found.scenario,
    null
  );
  expect(replay.failure?.fingerprint).toBe(found.failure.fingerprint);
  expect(
    (await replayScenario(auctionTarget(null), found.scenario, null)).failure
  ).toBeNull();
});

test('four binary races have four single and six paired deviations', async () => {
  async function run(maxSchedules: number) {
    const orders: string[] = [];
    const report = await exploreSchedules({
      target: auctionTarget(null),
      scenario: { ...BID_WHILE_CLOSING, steps: [round, round, round, round] },
      deviations: 2,
      maxSchedules,
      expired: () => false,
      limits: null,
      observe: ({ decisions }) => {
        orders.push(
          decisions.schedule
            .filter((pick) => pick.index > 0)
            .map((pick) => pick.at)
            .join(',')
        );
      },
    });
    expect(report.failures).toEqual([]);
    return { orders, complete: report.complete, explored: report.explored };
  }
  const all = await run(11);
  expect(all).toMatchObject({ explored: 11, complete: true });
  expect(all.orders.toSorted()).toEqual([
    '0',
    '0,1',
    '0,2',
    '0,3',
    '1',
    '1,2',
    '1,3',
    '2',
    '2,3',
    '3',
  ]);
  expect(await run(10)).toEqual({
    explored: 10,
    complete: false,
    orders: all.orders.slice(0, 9),
  });
});
