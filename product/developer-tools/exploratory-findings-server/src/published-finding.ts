import type { ScenarioReplay } from '@platform/deterministic-scenario-shared/replay';
import { readReplay } from '@platform/deterministic-scenario-shared/replay';
import {
  DOMAINS,
  FAULTS,
  GUARANTEES,
  MECHANISMS,
  SEVERITIES,
} from '@platform/deterministic-scenario-shared/taxonomy';
import { FINDING_KINDS } from '@platform/exploratory-testing-shared/classify';
import {
  FINDING_SCHEMA,
  FINDING_VERSION,
} from '@platform/exploratory-testing-shared/finding-artifact';
import * as z from 'zod';

const COUNT = z.int().min(0);
const NAME = z.string().min(1).max(200);
const TEXT = z.string().max(4_000);
export const COMMIT = z.string().regex(/^[0-9a-f]{40}$/);
export const FINGERPRINT = z.string().regex(/^[0-9a-f]{16}$/);
export const INSTANT = z.iso.datetime();

export const CLASSIFICATION = z.object({
  at: INSTANT,
  finding: z.enum(FINDING_KINDS),
  by: NAME,
  reasons: z.array(TEXT).max(20),
});

const INVARIANT = z.object({
  id: NAME,
  contract: TEXT,
  guarantee: z.enum(GUARANTEES),
  scope: TEXT,
  evidence: TEXT,
  basis: TEXT,
  trust: z.enum(['proven', 'provisional']),
});

const FAILURE = z.object({
  kind: z.enum([
    'invariant',
    'crash',
    'nondeterminism',
    'stalled',
    'generator',
  ]),
  invariant: NAME.nullable(),
  errorName: NAME,
  message: TEXT,
  frames: z.array(TEXT).max(20),
  fingerprint: FINGERPRINT,
  phase: z.enum(['open', 'steps', 'settle', 'close']),
  step: COUNT,
  virtualMs: z.number().min(0),
});

const REPORT = z.object({
  provenance: z.object({
    sha: COMMIT,
    at: INSTANT,
    campaign: NAME,
    runtime: NAME,
    synthetic: z.boolean(),
  }),
  versions: z.object({ fastCheck: NAME, runtime: NAME }),
  discovery: z.object({
    strategy: NAME,
    seed: z.int(),
    replayPath: z.string().max(500).nullable(),
    shrinks: COUNT,
  }),
  target: NAME,
  title: TEXT,
  domain: z.enum(DOMAINS),
  mechanisms: z.array(z.enum(MECHANISMS)).max(MECHANISMS.length),
  simulation: TEXT,
  sources: z.array(NAME).max(100),
  invariant: INVARIANT.nullable(),
  failure: FAILURE,
  expected: TEXT,
  actual: TEXT,
  actors: z.array(NAME).max(100),
  timeline: z
    .array(
      z.object({
        step: COUNT,
        action: NAME,
        args: TEXT,
        fromMs: z.number(),
        toMs: z.number(),
      })
    )
    .max(100),
  faults: z
    .array(
      z.object({
        step: COUNT,
        action: NAME,
        fault: z.enum(FAULTS),
        boundary: TEXT,
      })
    )
    .max(1_000),
  observed: TEXT,
  logs: z.array(TEXT).max(100),
  minimization: z.object({
    replays: COUNT,
    exhausted: z.boolean(),
    originalSteps: COUNT,
    steps: COUNT,
  }),
  confirmation: z.object({ attempts: COUNT, reproduced: COUNT }),
  classification: z.object({
    finding: z.enum(FINDING_KINDS),
    reproduction: z.enum(['confirmed', 'failed']),
    severity: z.enum(SEVERITIES),
    reasons: z.array(TEXT).max(20),
  }),
});

const PUBLISHED = z.object({
  schema: z.literal(FINDING_SCHEMA),
  version: z.literal(FINDING_VERSION),
  report: REPORT,
  history: z.array(CLASSIFICATION).min(1).max(50),
});

export type FindingReport = z.infer<typeof REPORT>;

export type PublishedFinding = {
  readonly fingerprint: string;
  readonly replay: ScenarioReplay;
  readonly report: FindingReport;
};

export function parsePublishedFinding(value: unknown): PublishedFinding {
  const { report } = PUBLISHED.parse(value);
  const replay = readReplay(value);
  if (replay.scenario.target !== report.target)
    throw new Error(
      `a finding on ${report.target} carries a scenario for ${replay.scenario.target}`
    );
  return { fingerprint: report.failure.fingerprint, replay, report };
}
