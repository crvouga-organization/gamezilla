import { describe, expect, test } from 'bun:test';
import { createDecisions } from '../src/decisions';
import { gossip, HARSH_NETWORK } from './decision-fixture';

const GOLDEN = [
  { seed: 7, heard: 3_151_357_899, trace: 2_607_687_970 },
  { seed: 424_242, heard: 2_687_929_758, trace: 3_358_722_674 },
  { seed: 99, heard: 3_960_133_921, trace: 28_480_909 },
] as const;

function digest(value: unknown): number {
  return Bun.hash.crc32(JSON.stringify(value));
}

describe('explicit simulation decisions', () => {
  test.each(GOLDEN)(
    'seed $seed keeps the order it had before decisions were recorded',
    async (golden) => {
      const { heard, trace } = await gossip(golden.seed, HARSH_NETWORK);
      expect([digest(heard), digest(trace)]).toEqual([
        golden.heard,
        golden.trace,
      ]);
    }
  );

  test.each(GOLDEN)(
    'the decisions of seed $seed replay it exactly under another seed',
    async ({ seed }) => {
      const original = await gossip(seed, HARSH_NETWORK);
      const replayed = await gossip(seed + 1, HARSH_NETWORK, {
        schedule: { rest: 'first', picks: original.log.schedule },
        network: { rest: 'reliable', picks: original.log.network },
      });
      expect(replayed.heard).toEqual(original.heard);
      expect(replayed.trace).toEqual(original.trace);
    }
  );

  test('an empty plan is first-come first-served on a reliable network', async () => {
    const calm = await gossip(7, HARSH_NETWORK, {
      schedule: { rest: 'first', picks: [] },
      network: { rest: 'reliable', picks: [] },
    });
    const again = await gossip(8, HARSH_NETWORK, {
      schedule: { rest: 'first', picks: [] },
      network: { rest: 'reliable', picks: [] },
    });
    expect(calm.heard).toEqual(again.heard);
    expect(calm.log.network).toEqual([]);
    expect(calm.log.schedule.every(({ index }) => index === 0)).toBe(true);
  });

  test('one pinned choice leaves every other seeded choice in place', async () => {
    const original = await gossip(7, HARSH_NETWORK);
    const contested = original.log.schedule.find(({ size }) => size > 1);
    if (contested === undefined) throw new Error('no contested choice');
    const moved = await gossip(7, HARSH_NETWORK, {
      schedule: {
        rest: 'seeded',
        picks: [
          { at: contested.at, index: (contested.index + 1) % contested.size },
        ],
      },
    });
    expect(moved.heard).not.toEqual(original.heard);
    expect(moved.log.schedule.slice(0, contested.at)).toEqual(
      original.log.schedule.slice(0, contested.at)
    );
  });
});

test('an explicit impairment overrides only its own sends and replays under a reliable plan', async () => {
  const plan = createDecisions({
    network: {
      rest: 'reliable',
      picks: [1, 3].map((nth) => ({ link: 'a', nth, deliveries: [9] })),
    },
  });
  const send = () =>
    plan.deliver('a', [1], () => ({ deliveries: [2, 3] })).deliveries;
  expect(send()).toEqual([1]);
  await expect(
    plan.withSeededNetwork(async () => {
      await plan.withSeededNetwork(async () => {
        expect(send()).toEqual([2, 3]);
      });
      expect(send()).toEqual([2, 3]);
      throw new Error('stop');
    })
  ).rejects.toThrow('stop');
  expect(send()).toEqual([9]);
  expect(send()).toEqual([1]);
  const replay = createDecisions({
    network: { rest: 'reliable', picks: plan.log().network },
  });
  const actual = plan
    .log()
    .sent.map(
      ({ link }) =>
        replay.deliver(link, [1], () => ({ deliveries: [] })).deliveries
    );
  expect(actual).toEqual([[1], [2, 3], [2, 3], [9], [1]]);
});

test('a branch samples new choices and sends without inheriting the discarded suffix', () => {
  const original = {
    schedule: { rest: 'first', picks: [0, 1].map((at) => ({ at, index: 1 })) },
    network: {
      rest: 'reliable',
      picks: [0, 1].map((nth) => ({ link: 'a', nth, deliveries: [] })),
    },
  } as const;
  const branch = createDecisions(original);
  function step(decisions: typeof branch) {
    const order = decisions.pickTask(['', '', ''], () => 2);
    const send = decisions.deliver('a', [1], () => ({ deliveries: [3] }));
    return [order, send.deliveries];
  }
  expect(step(branch)).toEqual([1, []]);
  branch.resumeSampling();
  expect(step(branch)).toEqual([2, [3]]);
  expect(step(branch)).toEqual([2, [3]]);
  const { schedule, network } = branch.log();
  const replay = createDecisions({
    schedule: { rest: 'first', picks: schedule },
    network: { rest: 'reliable', picks: network },
  });
  expect([step(replay), step(replay), step(replay)]).toEqual([
    [1, []],
    [2, [3]],
    [2, [3]],
  ]);
  expect(replay.log()).toEqual(branch.log());
  const untouched = createDecisions(original);
  expect([step(untouched), step(untouched)]).toEqual([
    [1, []],
    [1, []],
  ]);
});
