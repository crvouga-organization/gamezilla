import { deflateRawSync, inflateRawSync } from 'node:zlib';
import type { ScenarioReplay } from '@pkgs/deterministic-scenario-shared-ts/replay';
import { readReplay } from '@pkgs/deterministic-scenario-shared-ts/replay';
import {
  DOMAINS,
  FIDELITIES,
  MECHANISMS,
  SEVERITIES,
} from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import { COMPARISON_VERDICTS } from '@pkgs/exploratory-testing-shared-ts/compare-fidelities';
import * as z from 'zod';
import { REPRODUCTIONS, RESOLUTIONS } from './finding-states';
import type { FindingReport, PublishedFinding } from './published-finding';
import {
  CLASSIFICATION,
  COMMIT,
  FINGERPRINT,
  INSTANT,
} from './published-finding';

const RECORD_SCHEMA = 'exploratory-finding-record';
const RECORD_VERSION = 1;
const HISTORY_LIMIT = 30;
const ATTEMPT_LIMIT = 20;
const PLAIN_REPLAY_LIMIT = 8_000;
const PACKED_REPLAY_LIMIT = 24_000;
export const RECORD_MARK = '<!-- exploratory-finding-record -->';
const RECORD =
  /<!-- exploratory-finding-record -->\s*```json\n(?<json>[\s\S]*?)\n```/;

const COUNT = z.int().min(0);

const REPRODUCTION_ATTEMPT = z.object({
  at: INSTANT,
  sha: COMMIT,
  fidelity: z.enum(FIDELITIES),
  attempts: COUNT,
  reproduced: COUNT,
  by: z.string().max(200),
});

export const COMPARED_FINDING = z.object({
  fingerprint: FINGERPRINT,
  at: INSTANT,
  sha: COMMIT,
  fidelity: z.enum(FIDELITIES),
  verdict: z.enum(COMPARISON_VERDICTS),
  reason: z.string().max(4_000),
  attempts: COUNT,
  reproduced: COUNT,
  judgement: CLASSIFICATION.pick({ finding: true, reasons: true }).nullable(),
});
export type ComparedFinding = z.infer<typeof COMPARED_FINDING>;

const RECORD_FIELDS = z.object({
  schema: z.literal(RECORD_SCHEMA),
  version: z.literal(RECORD_VERSION),
  fingerprints: z.array(FINGERPRINT).min(1).max(100),
  synthetic: z.boolean(),
  target: z.string(),
  domain: z.enum(DOMAINS),
  invariant: z.string().nullable(),
  mechanisms: z.array(z.enum(MECHANISMS)),
  severity: z.enum(SEVERITIES),
  discovery: z.object({
    sha: COMMIT,
    at: INSTANT,
    fidelity: z.enum(FIDELITIES),
    campaign: z.string(),
    strategy: z.string(),
    seed: z.int(),
    replayPath: z.string().nullable(),
    runtime: z.string(),
    fastCheck: z.string(),
  }),
  shrunk: z
    .object({
      from: COUNT,
      to: COUNT,
      replays: COUNT,
      exhausted: z.boolean(),
    })
    .nullable()
    .default(null),
  reproduction: z.enum(REPRODUCTIONS),
  attempts: z.array(REPRODUCTION_ATTEMPT).max(ATTEMPT_LIMIT),
  comparison: COMPARED_FINDING.pick({
    at: true,
    sha: true,
    fidelity: true,
    verdict: true,
    reason: true,
  }).nullable(),
  lastSeen: INSTANT,
  lastSha: COMMIT,
  occurrences: COUNT,
  runs: COUNT,
  history: z.array(CLASSIFICATION).min(1).max(HISTORY_LIMIT),
  resolution: z
    .object({
      as: z.enum(RESOLUTIONS),
      at: INSTANT,
      sha: COMMIT,
      evidence: z.array(z.string().max(1_000)).max(10),
    })
    .nullable(),
  returned: COUNT,
  reopened: COUNT,
  intended: z.boolean(),
  replay: z.unknown(),
});

export type FindingRecord = Omit<z.infer<typeof RECORD_FIELDS>, 'replay'> & {
  readonly replay: ScenarioReplay | null;
};

export type ReproductionAttempt = z.infer<typeof REPRODUCTION_ATTEMPT>;

function packReplay(replay: ScenarioReplay | null): unknown {
  if (replay === null) return null;
  const text = JSON.stringify(replay);
  if (text.length <= PLAIN_REPLAY_LIMIT) return replay;
  const deflated = deflateRawSync(text, { level: 9 }).toString('base64');
  return deflated.length <= PACKED_REPLAY_LIMIT ? { deflated } : null;
}

function unpackReplay(value: unknown): ScenarioReplay | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || !('deflated' in value))
    return readReplay(value);
  return readReplay(
    JSON.parse(
      inflateRawSync(Buffer.from(String(value.deflated), 'base64'), {
        maxOutputLength: 4_000_000,
      }).toString('utf8')
    )
  );
}

export function recordBlock(record: FindingRecord): string {
  const json = JSON.stringify(
    {
      ...record,
      history: record.history.slice(-HISTORY_LIMIT),
      attempts: record.attempts.slice(-ATTEMPT_LIMIT),
      replay: packReplay(record.replay),
    },
    null,
    1
  )
    .replaceAll('`', '\\u0060')
    .replaceAll('<', '\\u003c');
  return [RECORD_MARK, '```json', json, '```', ''].join('\n');
}

export function readRecord(body: string): FindingRecord | null {
  const json = RECORD.exec(body.replaceAll('\r\n', '\n'))?.groups?.['json'];
  if (json === undefined) return null;
  const fields = RECORD_FIELDS.parse(JSON.parse(json));
  return { ...fields, replay: unpackReplay(fields.replay) };
}

function discoveryOf({
  report: { provenance, discovery, versions },
  replay,
}: PublishedFinding): FindingRecord['discovery'] {
  return {
    sha: provenance.sha,
    at: provenance.at,
    fidelity: replay.scenario.fidelity,
    campaign: provenance.campaign,
    strategy: discovery.strategy,
    seed: discovery.seed,
    replayPath: discovery.replayPath,
    runtime: provenance.runtime,
    fastCheck: versions.fastCheck,
  };
}

function shrunkBy({
  minimization: { originalSteps, steps, replays, exhausted },
}: FindingReport): FindingRecord['shrunk'] {
  return { from: originalSteps, to: steps, replays, exhausted };
}

export function newRecord(finding: PublishedFinding): FindingRecord {
  const { report, replay } = finding;
  const { provenance, confirmation, classification } = report;
  const { fidelity } = replay.scenario;
  return {
    schema: RECORD_SCHEMA,
    version: RECORD_VERSION,
    fingerprints: [finding.fingerprint],
    synthetic: provenance.synthetic,
    target: report.target,
    domain: report.domain,
    invariant: report.invariant?.id ?? null,
    mechanisms: report.mechanisms,
    severity: classification.severity,
    discovery: discoveryOf(finding),
    shrunk: shrunkBy(report),
    reproduction:
      packReplay(replay) === null ? 'pending' : classification.reproduction,
    attempts: [
      {
        at: provenance.at,
        sha: provenance.sha,
        fidelity,
        attempts: confirmation.attempts,
        reproduced: confirmation.reproduced,
        by: provenance.campaign,
      },
    ],
    comparison: null,
    lastSeen: provenance.at,
    lastSha: provenance.sha,
    occurrences: 1,
    runs: 1,
    history: [
      {
        at: provenance.at,
        finding: classification.finding,
        by: provenance.campaign,
        reasons: classification.reasons,
      },
    ],
    resolution: null,
    returned: 0,
    reopened: 0,
    intended: false,
    replay,
  };
}
