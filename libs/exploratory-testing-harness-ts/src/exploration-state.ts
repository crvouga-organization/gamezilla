import { readReplay } from '@pkgs/deterministic-scenario-shared-ts/replay';
import type { ExplorationCorpusEntry } from '@pkgs/exploratory-testing-shared-ts/exploration-corpus';
import { compactExplorationCorpus } from '@pkgs/exploratory-testing-shared-ts/exploration-corpus';
import * as z from 'zod';
import type { ExplorationHistory } from './exploration-history';
import { HISTORY, withGeneration } from './exploration-history';
import type { LaneReport, ShardReport } from './exploration-report';
import { COMMIT, INSTANT, readCorpusEntries } from './exploration-report';
import type { Generation, GenerationRun } from './generation';
import { summarizeGeneration } from './generation';

export const STATE_SCHEMA = 'gamezilla.exploration-state';
export const STATE_VERSION = 1;

const CORPUS_PER_TARGET = 40;
const FEATURES_PER_TARGET = 6_000;
const SIGHTING_LIMIT = 400;
const CANDIDATE_LIMIT = 30;

const SIGHTING = z.object({
  occurrences: z.int().min(0),
  runs: z.int().min(0),
  lastSeen: INSTANT,
  lastSha: COMMIT,
});

const STATE = z.object({
  schema: z.literal(STATE_SCHEMA),
  version: z.literal(STATE_VERSION),
  generation: z.int().min(1),
  sha: COMMIT,
  updatedAt: INSTANT,
  corpus: z.array(z.unknown()),
  coverage: z.record(
    z.string(),
    z.record(z.string(), z.tuple([z.number(), z.number()]))
  ),
  sightings: z.record(z.string(), SIGHTING),
  candidates: z.array(z.unknown()),
  history: HISTORY,
});

export type Sightings = Readonly<Record<string, z.infer<typeof SIGHTING>>>;
type CoverageBook = Readonly<
  Record<string, Readonly<Record<string, readonly [number, number]>>>
>;

export type ExplorationState = {
  readonly schema: typeof STATE_SCHEMA;
  readonly version: typeof STATE_VERSION;
  readonly generation: number;
  readonly sha: string;
  readonly updatedAt: string;
  readonly corpus: readonly ExplorationCorpusEntry[];
  readonly coverage: CoverageBook;
  readonly sightings: Sightings;
  readonly candidates: readonly unknown[];
  readonly history: ExplorationHistory;
};

export function readExplorationState(value: unknown): ExplorationState {
  const state = STATE.parse(value);
  return { ...state, corpus: readCorpusEntries(state.corpus) };
}

type CoverageMerge = { readonly book: CoverageBook; readonly novel: number };

function mergeCoverage(
  previous: CoverageBook,
  lanes: readonly LaneReport[],
  generation: number
): CoverageMerge {
  const book = new Map(
    Object.entries(previous).map(([target, features]) => [
      target,
      new Map(Object.entries(features)),
    ])
  );
  const seen = lanes.flatMap(({ targets }) =>
    Object.entries(targets).flatMap(([target, { features }]) =>
      Object.entries(features).map(([feature, count]) => ({
        target,
        feature,
        count,
      }))
    )
  );
  let novel = 0;
  for (const { target, feature, count } of seen) {
    const known = book.get(target) ?? new Map();
    book.set(target, known);
    const before = known.get(feature);
    if (before === undefined) novel += 1;
    known.set(feature, [(before?.[0] ?? 0) + count, generation]);
  }
  const pruned = [...book].map(([target, features]) => [
    target,
    Object.fromEntries(
      [...features]
        .sort(([, left], [, right]) => right[1] - left[1])
        .slice(0, FEATURES_PER_TARGET)
    ),
  ]);
  return { book: Object.fromEntries(pruned), novel };
}

type Found = { readonly fingerprint: string; readonly artifact: unknown };

function findingsIn(lanes: readonly LaneReport[]): readonly Found[] {
  return lanes
    .flatMap(({ findings }) => findings)
    .flatMap((artifact) => {
      try {
        const { fingerprint } = readReplay(artifact);
        return fingerprint === null ? [] : [{ fingerprint, artifact }];
      } catch {
        return [];
      }
    });
}

function mergeSightings(
  previous: Sightings,
  lanes: readonly LaneReport[],
  run: GenerationRun
): Sightings {
  const seen = new Map<string, number>();
  const observed: readonly (readonly [string, number])[] = [
    ...lanes.flatMap(({ recurrences }) => Object.entries(recurrences)),
    ...findingsIn(lanes).map(({ fingerprint }) => [fingerprint, 1] as const),
  ];
  for (const [fingerprint, count] of observed)
    seen.set(fingerprint, (seen.get(fingerprint) ?? 0) + count);
  const latest = [...seen].map(([fingerprint, count]) => {
    const before = previous[fingerprint];
    return [
      fingerprint,
      {
        occurrences: (before?.occurrences ?? 0) + count,
        runs: (before?.runs ?? 0) + 1,
        lastSeen: run.endedAt,
        lastSha: run.sha,
      },
    ] as const;
  });
  return Object.fromEntries(
    Object.entries({ ...previous, ...Object.fromEntries(latest) })
      .sort(([, left], [, right]) => (left.lastSeen < right.lastSeen ? 1 : -1))
      .slice(0, SIGHTING_LIMIT)
  );
}

function distinctFindings(lanes: readonly LaneReport[]): readonly unknown[] {
  const found = new Map<string, unknown>();
  for (const { fingerprint, artifact } of findingsIn(lanes))
    if (!found.has(fingerprint)) found.set(fingerprint, artifact);
  return [...found.values()];
}

export type MergedGeneration = {
  readonly state: ExplorationState;
  readonly generation: Generation;
  readonly findings: readonly unknown[];
};

export function mergeGeneration(
  previous: ExplorationState | null,
  shards: readonly ShardReport[],
  run: GenerationRun
): MergedGeneration {
  const number = (previous?.generation ?? 0) + 1;
  const lanes = shards.flatMap((shard) => shard.lanes);
  const { book, novel } = mergeCoverage(
    previous?.coverage ?? {},
    lanes,
    number
  );
  const generation = summarizeGeneration({
    generation: number,
    run,
    shards,
    novel,
  });
  const findings = distinctFindings(lanes);
  const found = lanes.flatMap(({ corpus }) => readCorpusEntries(corpus));
  return {
    generation,
    findings,
    state: {
      schema: STATE_SCHEMA,
      version: STATE_VERSION,
      generation: number,
      sha: run.sha,
      updatedAt: run.endedAt,
      corpus: compactExplorationCorpus(
        [...(previous?.corpus ?? []), ...found],
        CORPUS_PER_TARGET
      ).entries,
      coverage: book,
      sightings: mergeSightings(previous?.sightings ?? {}, lanes, run),
      candidates: findings.slice(0, CANDIDATE_LIMIT),
      history: withGeneration(previous?.history ?? null, generation),
    },
  };
}
