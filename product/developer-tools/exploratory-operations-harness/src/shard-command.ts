import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  groupsOf,
  knownTargets,
} from '@product/exploratory-testing-harness/catalog-targets';
import { readExplorationInput } from '@product/exploratory-testing-harness/exploration-input';
import { runShard } from '@product/exploratory-testing-harness/exploration-shard';
import {
  readJsonFile,
  writeJsonFile,
} from '@product/exploratory-testing-harness/json-files';
import { laneStarter } from '@product/exploratory-testing-harness/lane-process';
import { planLanes } from '@product/exploratory-testing-harness/stint-plan';
import type { Command } from './command';
import { required, wholeNumber } from './command';
export const shardCommand: Command = async (args, surroundings) => {
  const { values } = parseArgs({
    args,
    options: {
      input: { type: 'string' },
      shard: { type: 'string' },
      out: { type: 'string' },
      lanes: { type: 'string', default: '4' },
    },
  });
  const { clock, print } = surroundings;
  const path = resolve(required('input', values.input));
  const out = resolve(required('out', values.out));
  const shard = wholeNumber('shard', values.shard, { min: 1, max: 40 });
  const lanes = wholeNumber('lanes', values.lanes, { min: 1, max: 16 });
  const input = readExplorationInput(readJsonFile(path));
  const report = await runShard(
    {
      sha: input.sha,
      shard,
      lanes:
        planLanes(groupsOf(knownTargets(), []), {
          shards: input.shards,
          lanes,
        })[shard - 1] ?? [],
      minutes: input.minutes,
    },
    {
      ...surroundings,
      start: laneStarter({
        folder: join(dirname(out), `lanes-${String(shard)}`),
        input: path,
        only: [],
        clock,
      }),
      shouldYield: async () => false,
      save: (soFar) => writeJsonFile(out, soFar),
    }
  );
  writeJsonFile(out, report);
  for (const { lane, group, end, batches, problem } of report.lanes)
    print(
      `${lane} ${group}: ${end}, ${String(batches)} batches${problem === null ? '' : `, ${problem}`}`
    );
  return report.lanes.some(({ end }) => end === 'finished' || end === 'stopped')
    ? 0
    : 1;
};
