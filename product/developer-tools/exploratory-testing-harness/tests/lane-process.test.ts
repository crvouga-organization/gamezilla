// @io-wall-ok clock timers
import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { removeTree } from '@platform/fs-server/remove-tree';
import type { ScenarioGroup } from '@product/scenario-catalog-harness/scenario-groups';
import { explorationInput } from '../src/exploration-input';
import { runShard } from '../src/exploration-shard';
import { writeJsonFile } from '../src/json-files';
import { laneStarter } from '../src/lane-process';

const SHA = 'b'.repeat(40);
const GARAGE: ScenarioGroup = {
  name: 'garage',
  home: 'product/developer-tools/exploratory-testing-harness/tests/garage-group',
  targets: 'GARAGE_TARGETS',
  preloads: [],
};

test('a real lane that is asked to stop ends within seconds and keeps its results', async () => {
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
      groupNamed: () => GARAGE,
    });
    const { lanes } = await runShard(
      {
        sha: SHA,
        shard: 1,
        lanes: [[{ group: GARAGE.name, share: 1, rechecks: false }]],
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
    expect(lanes.map(({ end, problem }) => ({ end, problem }))).toEqual([
      { end: 'stopped', problem: null },
    ]);
    expect(lanes[0]?.batches).toBeGreaterThan(0);
    expect(wallClock.now() - startedAt).toBeLessThan(25_000);
  } finally {
    removeTree(folder);
  }
}, 60_000);
