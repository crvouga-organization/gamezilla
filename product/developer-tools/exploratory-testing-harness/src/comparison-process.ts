import { join } from 'node:path';
import { committedGroupOf } from '@libs/scenario-catalog-harness-ts/catalog-files';
import { SCENARIO_GROUP } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import { startPlayer } from '@libs/scenario-player-harness-ts/player-process';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import type { ScenarioResult } from '@pkgs/deterministic-scenario-shared-ts/fidelity-gaps';
import * as z from 'zod';
import { COMMIT, INSTANT } from './exploration-report';
import type { ComparisonResult } from './fidelity-comparisons';
import { COMPARED_AT, readComparisonResult } from './fidelity-comparisons';
import { readJsonIfPresent } from './json-files';

const ENTRY = join(import.meta.dir, 'comparison-player.ts');
const LIMIT_MS = 20 * 60_000;

const REQUEST = z.object({
  group: SCENARIO_GROUP,
  out: z.string(),
  result: z.unknown(),
  sha: COMMIT,
  at: INSTANT,
  campaign: z.string(),
});
type ComparisonRequest = z.infer<typeof REQUEST>;

export function readComparisonRequest(value: unknown): ComparisonRequest {
  return REQUEST.parse(value);
}

export type ComparisonFolder = Pick<
  ComparisonRequest,
  'sha' | 'at' | 'campaign'
> & {
  readonly folder: string;
  readonly timers: Timers;
};

export function comparisonStarter({
  folder,
  timers,
  ...provenance
}: ComparisonFolder): (
  key: string,
  simulated: ScenarioResult
) => Promise<ComparisonResult> {
  return async (key, simulated) => {
    const { target } = simulated.scenario;
    const group = present(committedGroupOf(target), target);
    const name = `compare-${key.replaceAll(/[^\w-]+/g, '-')}`;
    const request: ComparisonRequest = {
      group,
      out: join(folder, `${name}.result.json`),
      result: simulated,
      ...provenance,
    };
    const player = startPlayer({
      group,
      entry: ENTRY,
      folder,
      name,
      request,
      fidelity: COMPARED_AT,
    });
    const alarm = timers.setTimeout(() => player.signal('SIGKILL'), LIMIT_MS);
    const code = await player.exited;
    timers.clearTimeout(alarm);
    const answer = readJsonIfPresent(request.out);
    return answer === null
      ? {
          verdict: 'inconclusive',
          reason: `the player ended with code ${String(code)} before it had an answer`,
          attempts: 0,
          reproduced: 0,
          judgement: null,
          finding: null,
        }
      : readComparisonResult(answer);
  };
}
