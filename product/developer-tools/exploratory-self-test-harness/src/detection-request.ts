import { SCENARIO_GROUP } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import * as z from 'zod';
import { SOURCE_EDIT } from './mutant';

const COUNT = z.int().min(0);

const BUDGET = z.object({
  seed: z.string().min(1),
  seconds: z.number().positive(),
  scenarios: z.int().positive(),
});

const REQUEST = z.object({
  group: SCENARIO_GROUP,
  targets: z.array(z.string()).min(1),
  edit: SOURCE_EDIT,
  known: z.array(z.string()),
  budget: BUDGET,
  sha: z.string(),
  at: z.iso.datetime(),
  out: z.string(),
  beat: z.string(),
});

const DETECTION = z.object({
  target: z.string(),
  invariant: z.string().nullable(),
  failure: z.string(),
  fingerprint: z.string(),
  message: z.string(),
  strategy: z.string(),
  steps: COUNT,
  scenarios: COUNT,
  ms: z.number().min(0),
  artifact: z.unknown(),
});

const EXPLORED = z.object({
  finished: z.boolean(),
  loaded: z.boolean(),
  scenarios: COUNT,
  ms: z.number().min(0),
  explored: z.record(z.string(), COUNT),
  detection: DETECTION.nullable(),
  doubts: z.array(z.string()),
});

export type DetectionBudget = z.infer<typeof BUDGET>;
export type DetectionRequest = z.infer<typeof REQUEST>;
export type Detection = z.infer<typeof DETECTION>;
export type Explored = z.infer<typeof EXPLORED>;

export function readDetectionRequest(value: unknown): DetectionRequest {
  return REQUEST.parse(value);
}

export function readExplored(value: unknown): Explored {
  return EXPLORED.parse(value);
}
