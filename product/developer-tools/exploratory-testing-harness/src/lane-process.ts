import { join } from 'node:path';
import type { Clock } from '@platform/clock-shared/types';
import type { ScenarioGroup } from '@product/scenario-catalog-harness/scenario-groups';
import { scenarioGroup } from '@product/scenario-catalog-harness/scenario-groups';
import { startPlayer } from '@product/scenario-player-harness/player-process';
import * as z from 'zod';
import type { LaneRequest } from './exploration-input';
import type { LaneReport } from './exploration-report';
import { readLaneReport } from './exploration-report';
import type { LaneStart, RunningLane } from './exploration-shard';
import { readJsonIfPresent } from './json-files';

const ENTRY = join(import.meta.dir, 'lane-player.ts');

const BEAT = z.object({
  at: z.number(),
  batch: z
    .object({
      target: z.string(),
      plan: z.object({ strategy: z.string() }),
      seed: z.number(),
      runs: z.number(),
    })
    .nullable(),
});

export type LaneFolder = {
  readonly folder: string;
  readonly input: string;
  readonly only: readonly string[];
  readonly clock: Clock;
  readonly groupNamed?: (name: string) => ScenarioGroup;
};

export function laneStarter({
  folder,
  input,
  only,
  clock,
  groupNamed = scenarioGroup,
}: LaneFolder): (start: LaneStart) => RunningLane {
  return ({ lane, group: name, minutes, rechecks }) => {
    const group = groupNamed(name);
    const request: LaneRequest = {
      lane,
      group,
      minutes,
      rechecks,
      only: [...only],
      input,
      report: join(folder, `${lane}.report.json`),
      beat: join(folder, `${lane}.beat.json`),
    };
    const startedAt = clock.now();
    const player = startPlayer({
      group,
      entry: ENTRY,
      request,
      folder,
      name: lane,
    });
    const beat = () => {
      const last = readJsonIfPresent(request.beat);
      return last === null ? null : BEAT.parse(last);
    };
    return {
      exited: player.exited,
      stop: () => player.signal('SIGTERM'),
      kill: () => player.signal('SIGKILL'),
      silentMs: () => clock.now() - (beat()?.at ?? startedAt),
      report: (): LaneReport | null => {
        const last = readJsonIfPresent(request.report);
        return last === null ? null : readLaneReport(last);
      },
      doing: () => {
        const batch = beat()?.batch;
        return batch === null || batch === undefined
          ? 'nothing yet'
          : `${batch.plan.strategy} on ${batch.target} with seed ${String(batch.seed)} and ${String(batch.runs)} scenarios`;
      },
    };
  };
}
