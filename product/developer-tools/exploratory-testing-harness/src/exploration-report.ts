import { parseScenario } from '@platform/deterministic-scenario-shared/scenario';
import type { ExplorationCorpusEntry } from '@platform/exploratory-testing-shared/exploration-corpus';
import * as z from 'zod';

export const SHARD_SCHEMA = 'exploration-shard';
export const SHARD_VERSION = 1;

const AMOUNT = z.number().min(0);
export const AMOUNTS = z.record(z.string(), AMOUNT);
export const INSTANT = z.iso.datetime();
export const COMMIT = z.string().regex(/^[0-9a-f]{40}$/);

const TARGET_REPORT = z.object({
  batches: AMOUNT,
  scenarios: AMOUNT,
  shrinkScenarios: AMOUNT,
  applied: AMOUNT,
  skipped: AMOUNT,
  idle: AMOUNT,
  virtualMs: AMOUNT,
  elapsedMs: AMOUNT,
  searchMs: AMOUNT.optional(),
  faultSearch: z
    .object({
      candidates: AMOUNT,
      explored: AMOUNT,
      skipped: AMOUNT,
      fired: AMOUNT,
      recovered: AMOUNT.optional(),
      unconfirmed: AMOUNT,
    })
    .optional(),
  schedules: AMOUNT,
  independentSchedules: AMOUNT,
  determinismAudits: AMOUNT,
  checks: AMOUNTS,
  strategies: AMOUNTS,
  features: AMOUNTS,
});

const LANE_REPORT = z.object({
  lane: z.string(),
  group: z.string(),
  seed: z.string(),
  startedAt: INSTANT,
  endedAt: INSTANT,
  end: z.enum([
    'running',
    'finished',
    'stopped',
    'interrupted',
    'hung',
    'crashed',
  ]),
  batches: AMOUNT,
  targets: z.record(z.string(), TARGET_REPORT),
  corpus: z.array(z.unknown()),
  findings: z.array(z.unknown()),
  recurrences: AMOUNTS,
  problem: z.string().nullable(),
});

const SHARD_REPORT = z.object({
  schema: z.literal(SHARD_SCHEMA),
  version: z.literal(SHARD_VERSION),
  sha: COMMIT,
  shard: z.string(),
  startedAt: INSTANT,
  endedAt: INSTANT,
  yielded: z.boolean(),
  lanes: z.array(LANE_REPORT),
});

export type TargetReport = z.infer<typeof TARGET_REPORT>;
export type LaneReport = z.infer<typeof LANE_REPORT>;
export type ShardReport = z.infer<typeof SHARD_REPORT>;

const CORPUS_ENTRY = z.object({
  id: z.string(),
  scenario: z.unknown(),
  features: z.array(z.string()),
});

export function readCorpusEntries(
  values: readonly unknown[]
): readonly ExplorationCorpusEntry[] {
  return values.flatMap((value) => {
    try {
      const { id, scenario, features } = CORPUS_ENTRY.parse(value);
      return [{ id, scenario: parseScenario(scenario), features }];
    } catch {
      return [];
    }
  });
}

export function readLaneReport(value: unknown): LaneReport {
  return LANE_REPORT.parse(value);
}

export function readShardReport(value: unknown): ShardReport {
  return SHARD_REPORT.parse(value);
}
