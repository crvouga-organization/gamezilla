// @io-wall-ok clock timers
import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { NOTHING_FAILS_UNSEEN } from '@platform/deterministic-scenario-shared/unseen-failures';
import { removeTree } from '@platform/fs-server/remove-tree';
import type { ScenarioGroup } from '@product/scenario-catalog-harness/scenario-groups';
import { explorationInput } from '../src/exploration-input';
import type { ShardReport } from '../src/exploration-report';
import { runShard } from '../src/exploration-shard';
import { writeJsonFile } from '../src/json-files';
import { laneStarter } from '../src/lane-process';

const SHA = 'b'.repeat(40);
const ENTER = { action: 'enter', args: [] };
const GARAGE: ScenarioGroup = {
  name: 'garage',
  home: 'product/developer-tools/exploratory-testing-harness/tests/garage-group',
  targets: 'GARAGE_TARGETS',
  preloads: [],
};

async function stoppedAfterSeconds(group: ScenarioGroup): Promise<ShardReport> {
  const folder = mkdtempSync(join(tmpdir(), 'lane-process-'));
  const input = join(folder, 'input.json');
  const startedAt = wallClock.now();
  const minutes = 5;
  try {
    writeJsonFile(
      input,
      explorationInput(
        {
          campaign: 'stopped-lane',
          profile: 'quick',
          sha: SHA,
          startedAt: new Date(startedAt).toISOString(),
          minutes,
          shards: 1,
          known: [],
          emphasis: {},
          comparisons: [],
        },
        null
      )
    );
    const start = laneStarter({
      folder,
      input,
      only: [],
      clock: wallClock,
      groupNamed: () => group,
    });
    return await runShard(
      {
        sha: SHA,
        shard: 1,
        lanes: [[{ group: group.name, share: 1, rechecks: false }]],
        minutes,
      },
      {
        clock: wallClock,
        timers: wallTimers,
        start,
        stopRequested: () => wallClock.now() - startedAt > 4_000,
        shouldYield: () => Promise.resolve(false),
        save: () => undefined,
      }
    );
  } finally {
    removeTree(folder);
  }
}

test('a real lane that is asked to stop ends within seconds and keeps its results', async () => {
  const startedAt = wallClock.now();
  const { lanes } = await stoppedAfterSeconds(GARAGE);
  expect(lanes.map(({ end, problem }) => ({ end, problem }))).toEqual([
    { end: 'stopped', problem: null },
  ]);
  expect(lanes[0]?.batches).toBeGreaterThan(0);
  expect(wallClock.now() - startedAt).toBeLessThan(25_000);
}, 60_000);

test('a real lane outlives an error that nothing handles and files the scenario behind it', async () => {
  const { lanes } = await stoppedAfterSeconds({
    ...GARAGE,
    targets: 'FORGETFUL_TARGETS',
  });
  expect(lanes.map(({ end, problem }) => ({ end, problem }))).toEqual([
    { end: 'stopped', problem: null },
  ]);
  expect(lanes[0]?.batches).toBeGreaterThan(1);
  expect(lanes[0]?.findings).toMatchObject([
    {
      replay: { scenario: { steps: [ENTER, ENTER, ENTER] } },
      report: {
        invariant: { id: NOTHING_FAILS_UNSEEN.id },
        actual: 'the full sign is broken',
      },
    },
  ]);
}, 60_000);
