import { join } from 'node:path';
import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import { explorationInput } from './exploration-input';
import type { ProfileName } from './exploration-profiles';
import { runShard } from './exploration-shard';
import type { MergedGeneration } from './exploration-state';
import { mergeGeneration } from './exploration-state';
import { generationSummary } from './generation-summary';
import { writeJsonFile } from './json-files';
import { laneStarter } from './lane-process';
import type { TargetGroup } from './stint-plan';
import { planLanes } from './stint-plan';

export type LocalExploration = {
  readonly groups: readonly TargetGroup[];
  readonly lanes: number;
  readonly only: readonly string[];
  readonly emphasis: Readonly<Record<string, number>>;
  readonly minutes: number;
  readonly profile: ProfileName;
  readonly seed: string;
  readonly sha: string;
  readonly folder: string;
};

export type LocalSurroundings = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly stopRequested: () => boolean;
};

export type LocalResult = MergedGeneration & { readonly summary: string };

export async function exploreLocally(
  request: LocalExploration,
  surroundings: LocalSurroundings
): Promise<LocalResult> {
  const { clock } = surroundings;
  const { folder, minutes, seed, sha, profile, groups, lanes } = request;
  const [plan = []] = planLanes(groups, { shards: 1, lanes });
  const startedAt = new Date(clock.now()).toISOString();
  const input = join(folder, 'input.json');
  writeJsonFile(
    input,
    explorationInput(
      {
        campaign: seed,
        profile,
        sha,
        startedAt,
        minutes,
        shards: 1,
        known: [],
        emphasis: { ...request.emphasis },
        comparisons: [],
      },
      null
    )
  );
  const shard = await runShard(
    { sha, shard: 1, lanes: plan, minutes },
    {
      ...surroundings,
      start: laneStarter({ folder, input, only: request.only, clock }),
      shouldYield: () => Promise.resolve(false),
      save: () => undefined,
    }
  );
  const merged = mergeGeneration(null, [shard], {
    campaign: seed,
    profile,
    sha,
    startedAt,
    endedAt: new Date(clock.now()).toISOString(),
    url: 'local',
    lostRunners: 0,
    comparisons: {},
  });
  return { ...merged, summary: generationSummary(merged.generation, [shard]) };
}
