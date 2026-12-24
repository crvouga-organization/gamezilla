import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { LaneReport, ShardReport } from '../src/exploration-report';
import { readShardReport } from '../src/exploration-report';
import type { LaneStart, RunningLane } from '../src/exploration-shard';
import { runShard } from '../src/exploration-shard';
import type { LanePlan } from '../src/stint-plan';

type Behaviour =
  | 'explores'
  | 'hangs'
  | 'crashes'
  | 'ignores-stop'
  | 'starts-for-ever';

const SHA = 'b'.repeat(40);
const TICK_MS = 5_000;
const MINUTE_MS = 60_000;

function reportOf(start: LaneStart, end: LaneReport['end']): LaneReport {
  return {
    lane: start.lane,
    group: start.group,
    seed: start.lane,
    startedAt: '2026-12-22T00:00:00.000Z',
    endedAt: '2026-12-22T00:00:00.000Z',
    end,
    batches: 1,
    targets: {},
    corpus: [],
    findings: [],
    recurrences: {},
    problem: null,
  };
}

function whole(group: string): LanePlan {
  return [{ group, share: 1, rechecks: true }];
}

function shardOf(
  behaviours: readonly Behaviour[],
  lanes: readonly LanePlan[] = [whole('a'), whole('b')]
) {
  const { clock, timers } = createHarnessClock();
  const started: LaneStart[] = [];
  const asked = { stop: false, yield: false };
  const saved: ShardReport[] = [];

  const start = (lane: LaneStart): RunningLane => {
    const behaviour = behaviours[started.length] ?? 'explores';
    started.push(lane);
    const startedAt = clock.now();
    const ended = Promise.withResolvers<number>();
    const state: { end: LaneReport['end'] } = { end: 'running' };
    const finish = (end: LaneReport['end'], code: number) => {
      state.end = end;
      ended.resolve(code);
    };
    if (behaviour === 'explores')
      timers.setTimeout(() => finish('finished', 0), lane.minutes * MINUTE_MS);
    if (behaviour === 'crashes')
      timers.setTimeout(() => finish('running', 1), MINUTE_MS);
    return {
      exited: ended.promise,
      stop: () => {
        if (behaviour === 'explores') finish('stopped', 0);
        if (behaviour === 'starts-for-ever') finish('running', 143);
      },
      kill: () => ended.resolve(137),
      silentMs: () => (behaviour === 'hangs' ? clock.now() - startedAt : 0),
      report: () =>
        behaviour === 'starts-for-ever' ? null : reportOf(lane, state.end),
      doing: () => 'broad on test/garage',
    };
  };

  const run = async (minutes: number, until: () => void = () => undefined) => {
    const done = runShard(
      { sha: SHA, shard: 1, lanes, minutes },
      {
        clock,
        timers,
        start,
        stopRequested: () => asked.stop,
        shouldYield: () => Promise.resolve(asked.yield),
        save: (soFar) => saved.push(soFar),
      }
    );
    until();
    for (let tick = 0; tick < 400; tick++) {
      clock.advance(TICK_MS);
      for (let turn = 0; turn < 4; turn++) await Promise.resolve();
    }
    return done;
  };
  return { asked, started, saved, run };
}

function endsOf(report: ShardReport | undefined): readonly string[] {
  return (report?.lanes ?? []).map(({ lane, end }) => `${lane} ${end}`);
}

describe('one runner and its lanes', () => {
  test('every lane explores its group for the whole time', async () => {
    const shard = shardOf([]);
    const report = await shard.run(20);
    expect(readShardReport(JSON.parse(JSON.stringify(report)))).toEqual(report);
    expect(report.lanes.map(({ lane, end }) => [lane, end])).toEqual([
      ['s1l1r1', 'finished'],
      ['s1l2r1', 'finished'],
    ]);
    expect(shard.started.map(({ group }) => group)).toEqual(['a', 'b']);
  });

  test('a lane with several groups gives each its share of the time', async () => {
    const shard = shardOf(
      ['explores', 'crashes'],
      [
        [
          { group: 'a', share: 0.75, rechecks: true },
          { group: 'b', share: 0.25, rechecks: true },
        ],
      ]
    );
    const report = await shard.run(20);
    expect(endsOf(report)).toEqual([
      's1l1r1 finished',
      's1l1r2 crashed',
      's1l1r3 finished',
    ]);
    expect(
      shard.started.map(({ group, minutes, rechecks }) => [
        group,
        Math.round(minutes),
        rechecks,
      ])
    ).toEqual([
      ['a', 15, true],
      ['b', 5, true],
      ['b', 4, false],
    ]);
  });

  test('a lane that hangs is reported and replaced', async () => {
    const shard = shardOf(['hangs', 'explores']);
    const { lanes } = await shard.run(20);
    const [hung, next] = lanes.filter(({ group }) => group === 'a');
    expect(hung).toMatchObject({
      end: 'hung',
      problem: 'the lane stopped responding while running broad on test/garage',
    });
    expect(next).toMatchObject({ lane: 's1l1r2', end: 'finished' });
    expect(shard.started[2]?.minutes).toBeLessThan(18);
  });

  test('a lane that crashes keeps what it had saved', async () => {
    const shard = shardOf(['explores', 'crashes']);
    const { lanes } = await shard.run(20);
    const [crashed] = lanes.filter(({ group }) => group === 'b');
    expect(crashed).toMatchObject({ end: 'crashed', batches: 1 });
    expect(crashed?.problem).toContain('exited with code 1');
  });
});

describe('ending early', () => {
  test('a runner that vanishes leaves behind what its lanes had found', async () => {
    const shard = shardOf(['crashes', 'explores']);
    await shard.run(20);
    expect(endsOf(shard.saved.at(0))).toEqual([
      's1l1r1 interrupted',
      's1l2r1 interrupted',
    ]);
    expect(endsOf(shard.saved.at(-1))).toEqual([
      's1l1r1 crashed',
      's1l1r2 interrupted',
      's1l2r1 interrupted',
    ]);
    const [soFar] = shard.saved;
    expect(readShardReport(JSON.parse(JSON.stringify(soFar)))).toEqual(
      soFar ?? expect.unreachable()
    );
  });

  test('a runner that must stop lets its lanes finish their batch', async () => {
    const shard = shardOf([]);
    const { lanes, yielded } = await shard.run(20, () => {
      shard.asked.stop = true;
    });
    expect(yielded).toBe(false);
    expect(lanes.map(({ end }) => end)).toEqual(['stopped', 'stopped']);
  });

  test('a lane that ignores the request is ended after a while', async () => {
    const shard = shardOf(['ignores-stop', 'explores']);
    const { lanes } = await shard.run(20, () => {
      shard.asked.stop = true;
    });
    expect(lanes.map(({ end }) => end)).toEqual(['hung', 'stopped']);
  });

  test('a lane that is asked to stop before it began is no lost lane', async () => {
    const shard = shardOf(['starts-for-ever', 'explores']);
    const { lanes } = await shard.run(20, () => {
      shard.asked.stop = true;
    });
    expect(
      lanes.map(({ end, batches, problem }) => [end, batches, problem])
    ).toEqual([
      ['stopped', 0, null],
      ['stopped', 1, null],
    ]);
  });

  test('it makes room when other work is waiting for a runner', async () => {
    const shard = shardOf([]);
    const report = await shard.run(20, () => {
      shard.asked.yield = true;
    });
    expect(report.yielded).toBe(true);
    expect(report.lanes.map(({ end }) => end)).toEqual(['stopped', 'stopped']);
  });
});
