import * as z from 'zod';
import type { Mutant } from './mutant';
import { DEFECT_KINDS, packageOf } from './mutant';

export const DETECTION_SCHEMA = 'defect-detection';
const DETECTION_VERSION = 1;

export const DETECTION_OUTCOMES = [
  'found',
  'survived',
  'not reached',
  'unrelated',
  'stalled',
  'refused at start',
  'unfinished',
] as const;
export type DetectionOutcome = (typeof DETECTION_OUTCOMES)[number];

const COUNT = z.int().min(0);

const PLANTED = z.object({
  id: z.string(),
  kind: z.enum(DEFECT_KINDS),
  package: z.string(),
  file: z.string(),
  breaks: z.string(),
});

const UNEDITED_FAILURE = z.object({
  target: z.string(),
  invariant: z.string().nullable(),
  failure: z.string(),
  fingerprint: z.string(),
  message: z.string(),
});

const RESULT = PLANTED.extend({
  outcome: z.enum(DETECTION_OUTCOMES),
  target: z.string().nullable(),
  invariant: z.string().nullable(),
  failure: z.string().nullable(),
  fingerprint: z.string().nullable(),
  strategy: z.string().nullable(),
  steps: COUNT.nullable(),
  scenarios: COUNT,
  ms: z.number().min(0),
  explored: z.record(z.string(), COUNT),
  detail: z.string(),
  uneditedFailures: z.array(UNEDITED_FAILURE).default([]),
});

const TOTAL = z.object({
  name: z.string(),
  mutants: COUNT,
  outcomes: z.record(z.enum(DETECTION_OUTCOMES), COUNT),
});

const RUN = z.object({
  sha: z.string(),
  seed: z.string(),
  seconds: z.number(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
});

const REPORT = RUN.extend({
  schema: z.literal(DETECTION_SCHEMA),
  version: z.literal(DETECTION_VERSION),
  results: z.array(RESULT),
  others: z.array(PLANTED),
  all: TOTAL,
  kinds: z.array(TOTAL),
  packages: z.array(TOTAL),
  uncovered: z.record(z.string(), z.array(z.string())),
  problems: z.array(z.string()),
});

export type DetectionRun = z.infer<typeof RUN>;
export type PlantedDefect = z.infer<typeof PLANTED>;
export type UneditedFailure = z.infer<typeof UNEDITED_FAILURE>;
export type MutantResult = z.infer<typeof RESULT>;
export type DetectionTotal = z.infer<typeof TOTAL>;
export type DetectionReport = z.infer<typeof REPORT>;

export type LeftOut = {
  readonly others: readonly PlantedDefect[];
  readonly uncovered: DetectionReport['uncovered'];
  readonly problems: readonly string[];
};

export function readDetectionReport(value: unknown): DetectionReport {
  return REPORT.parse(value);
}

export function plantedDefect({
  id,
  kind,
  file,
  breaks,
}: Mutant): PlantedDefect {
  return { id, kind, package: packageOf(file), file, breaks };
}

export function unfinished(
  { id, kind, package: owner, file, breaks }: PlantedDefect,
  detail: string
): MutantResult {
  return {
    id,
    kind,
    package: owner,
    file,
    breaks,
    outcome: 'unfinished',
    target: null,
    invariant: null,
    failure: null,
    fingerprint: null,
    strategy: null,
    steps: null,
    scenarios: 0,
    ms: 0,
    explored: {},
    detail,
    uneditedFailures: [],
  };
}

function totalOf(
  name: string,
  results: readonly MutantResult[]
): DetectionTotal {
  const count = (outcome: DetectionOutcome): number =>
    results.filter((result) => result.outcome === outcome).length;
  return {
    name,
    mutants: results.length,
    outcomes: {
      found: count('found'),
      survived: count('survived'),
      'not reached': count('not reached'),
      unrelated: count('unrelated'),
      stalled: count('stalled'),
      'refused at start': count('refused at start'),
      unfinished: count('unfinished'),
    },
  };
}

function totalsBy(
  results: readonly MutantResult[],
  name: (result: MutantResult) => string
): DetectionTotal[] {
  return [...Map.groupBy(results, name)]
    .map(([group, members]) => totalOf(group, members))
    .toSorted((left, right) => (left.name < right.name ? -1 : 1));
}

export function detectionReport(
  run: DetectionRun,
  results: readonly MutantResult[],
  { others, uncovered, problems }: LeftOut
): DetectionReport {
  return {
    schema: DETECTION_SCHEMA,
    version: DETECTION_VERSION,
    ...run,
    results: [...results],
    others: [...others],
    all: totalOf('all', results),
    kinds: totalsBy(results, ({ kind }) => kind),
    packages: totalsBy(results, (result) => result.package),
    uncovered,
    problems: [...problems],
  };
}

export function isWholeAndSound({
  all: { outcomes },
  results,
  problems,
}: DetectionReport): boolean {
  return (
    problems.length === 0 &&
    results.every(({ uneditedFailures }) => uneditedFailures.length === 0) &&
    outcomes.unrelated === 0 &&
    outcomes.unfinished === 0
  );
}
