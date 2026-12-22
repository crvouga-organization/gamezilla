import { SCENARIO_GROUP } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import type { ExplorationCorpusEntry } from '@pkgs/exploratory-testing-shared-ts/exploration-corpus';
import * as z from 'zod';
import { PROFILES } from './exploration-profiles';
import {
  AMOUNTS,
  COMMIT,
  INSTANT,
  readCorpusEntries,
} from './exploration-report';
import type { ExplorationState } from './exploration-state';
import { PLANNED_COMPARISON } from './fidelity-comparisons';

export const INPUT_SCHEMA = 'gamezilla.exploration-input';
export const INPUT_VERSION = 1;

const INPUT = z.object({
  schema: z.literal(INPUT_SCHEMA),
  version: z.literal(INPUT_VERSION),
  campaign: z.string().min(1),
  profile: z.enum(PROFILES),
  sha: COMMIT,
  startedAt: INSTANT,
  minutes: z.number().positive(),
  shards: z.int().min(0),
  known: z.array(z.string()),
  emphasis: AMOUNTS,
  comparisons: z.array(PLANNED_COMPARISON),
  corpus: z.array(z.unknown()),
  coverage: z.record(z.string(), AMOUNTS),
  candidates: z.array(z.unknown()),
});

export type ExplorationInput = Omit<z.infer<typeof INPUT>, 'corpus'> & {
  readonly corpus: readonly ExplorationCorpusEntry[];
};

const LANE_REQUEST = z.object({
  lane: z.string(),
  group: SCENARIO_GROUP,
  minutes: z.number().positive(),
  rechecks: z.boolean(),
  only: z.array(z.string()),
  input: z.string(),
  report: z.string(),
  beat: z.string(),
});

export type LaneRequest = z.infer<typeof LANE_REQUEST>;

export function readLaneRequest(value: unknown): LaneRequest {
  return LANE_REQUEST.parse(value);
}

export function readExplorationInput(value: unknown): ExplorationInput {
  const input = INPUT.parse(value);
  return { ...input, corpus: readCorpusEntries(input.corpus) };
}

export type PlannedExploration = Pick<
  ExplorationInput,
  | 'campaign'
  | 'profile'
  | 'sha'
  | 'startedAt'
  | 'minutes'
  | 'shards'
  | 'known'
  | 'emphasis'
  | 'comparisons'
>;

export function explorationInput(
  plan: PlannedExploration,
  state: ExplorationState | null
): ExplorationInput {
  const coverage = Object.entries(state?.coverage ?? {}).map(
    ([target, features]) => [
      target,
      Object.fromEntries(
        Object.entries(features).map(([feature, [count]]) => [feature, count])
      ),
    ]
  );
  return {
    schema: INPUT_SCHEMA,
    version: INPUT_VERSION,
    ...plan,
    corpus: state?.corpus ?? [],
    coverage: Object.fromEntries(coverage),
    candidates: [...(state?.candidates ?? [])],
  };
}
