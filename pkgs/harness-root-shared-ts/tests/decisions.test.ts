import { describe, expect, test } from 'bun:test';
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
